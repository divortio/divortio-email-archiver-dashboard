/**
 * @file Internal API module for fetching dashboard metrics with a dual-caching layer and robust error handling.
 * @version 1.3.0
 */

/**
 * @typedef {import('./index.mjs').Env} Env
 * @typedef {import('@cloudflare/workers-types').Request} Request
 * @typedef {import('@cloudflare/workers-types').D1PreparedStatement} D1PreparedStatement
 */

/**
 * A helper function that wraps a D1 query with a cache layer.
 * It uses the request's URL to create a cache key scoped to the worker's domain,
 * following Cloudflare's best practices. It sets both edge and browser cache headers.
 * @param {Request} request The original incoming request.
 * @param {D1PreparedStatement} statement The D1 prepared statement to execute.
 * @param {string} cacheKey A unique key for this query.
 * @param {Env} env The worker's environment object.
 * @returns {Promise<any>} The results from the D1 query (either cached or fresh).
 */
async function queryWithCache(request, statement, cacheKey, env) {
    const cache = caches.default;
    const url = new URL(request.url);
    url.pathname = `/cache/${cacheKey}`;
    const cacheUrl = new URL(url);

    let response = await cache.match(cacheUrl);
    if (response) {
        console.log(`Cache HIT for key: ${cacheKey}`);
        return response.json();
    }

    console.log(`Cache MISS for key: ${cacheKey}`);
    const {results} = await statement.all();
    const dataToCache = results || [];

    response = new Response(JSON.stringify(dataToCache), {
        headers: {'Content-Type': 'application/json'},
    });

    const edgeTtl = env.EDGE_CACHE_TTL_SECONDS || 60;
    const browserTtl = env.BROWSER_CACHE_TTL_SECONDS || 30;
    response.headers.set('Cache-Control', `public, s-maxage=${edgeTtl}, max-age=${browserTtl}`);

    // Use a simple context to cache in the background without blocking the response.
    const ctx = {waitUntil: (promise) => promise};
    ctx.waitUntil(cache.put(cacheUrl, response.clone()));

    return dataToCache;
}


export default {
    /**
     * Fetches the number of emails processed per hour over the last 24 hours.
     * @param {Request} request
     * @param {Env} env
     * @returns {Promise<Array<{hour: string, count: number}>>}
     */
    async getThroughput(request, env) {
        try {
            const query = `
                SELECT
                    strftime('%Y-%m-%d %H:00', processed_unix_seconds, 'unixepoch') as hour,
                    COUNT(id)                                                       as count
                    FROM emails
                    WHERE
                        processed_unix_seconds > (strftime('%s', 'now') - 86400)
                    GROUP BY
                        hour
                    ORDER BY
                        hour ASC;
            `;
            const statement = env.EMAIL_DB.prepare(query);
            return await queryWithCache(request, statement, "throughput-24h", env);
        } catch (error) {
            console.error("Failed to get throughput:", error);
            // Graceful fallback: return an empty array for the chart.
            return [];
        }
    },

    /**
     * Fetches overall processing stats for the last 24 hours.
     * @param {Request} request
     * @param {Env} env
     * @returns {Promise<{total: number, avg_latency_seconds: number}>}
     */
    async getProcessingStats(request, env) {
        try {
            const query = `
                SELECT
                    COUNT(id) as total,
                    CAST(AVG(processed_unix_seconds - original_unix_seconds) AS INTEGER) as avg_latency_seconds
                FROM emails
                WHERE processed_unix_seconds > (strftime('%s','now') - 86400);
            `;
            const statement = env.EMAIL_DB.prepare(query);
            const results = await queryWithCache(request, statement, "processing-stats-24h", env);
            const result = results[0];
            return {
                total: result?.total || 0,
                avg_latency_seconds: result?.avg_latency_seconds || 0,
            };
        } catch (error) {
            console.error("Failed to get processing stats:", error);
            return {total: 0, avg_latency_seconds: 0};
        }
    },

    /**
     * Fetches the 20 most recently archived emails.
     * @param {Request} request
     * @param {Env} env
     * @returns {Promise<Array<{processed_timestamp_et: string, original_from: string, original_subject: string, tags_str: string}>>}
     */
    async getRecentActivity(request, env) {
        try {
            const query = `
                SELECT processed_timestamp_et, original_from, original_subject, tags_str
                FROM emails
                ORDER BY processed_unix_seconds DESC
                LIMIT 20;
            `;
            const statement = env.EMAIL_DB.prepare(query);
            return await queryWithCache(request, statement, "recent-activity-20", env);
        } catch (error) {
            console.error("Failed to get recent activity:", error);
            return [];
        }
    },

    /**
     * Fetches the current message count from the email processing queue.
     * @param {Env} env
     * @returns {Promise<{count: number}>}
     */
    async getQueueStats(env) {
        // This is a placeholder as direct queue metrics require authenticated
        // calls to the Cloudflare API, which is beyond the scope of this worker.
        return {count: 0};
    },

    /**
     * Fetches the top 10 senders by email count.
     * @param {Request} request
     * @param {Env} env
     * @returns {Promise<Array<{original_from: string, count: number}>>}
     */
    async getSenderStats(request, env) {
        try {
            const query = `
                SELECT
                    original_from,
                    COUNT(id) as count
                    FROM emails
                    GROUP BY
                        original_from
                    ORDER BY
                        count DESC
                    LIMIT 10;
            `;
            const statement = env.EMAIL_DB.prepare(query);
            return await queryWithCache(request, statement, "sender-stats-top10", env);
        } catch (error) {
            console.error("Failed to get sender stats:", error);
            return [];
        }
    },

    /**
     * Fetches statistics about attachment types (count and total size).
     * @param {Request} request
     * @param {Env} env
     * @returns {Promise<Array<{file_extension: string, count: number, total_size_mb: string}>>}
     */
    async getAttachmentStats(request, env) {
        try {
            const query = `
                SELECT
                    file_extension,
                    COUNT(id)                                         as count,
                    CAST(SUM(size_bytes) / (1024.0 * 1024.0) AS REAL) as total_size_mb
                    FROM attachments
                    WHERE
                        file_extension IS NOT NULL
                    GROUP BY
                        file_extension
                    ORDER BY
                        count DESC;
            `;
            const statement = env.EMAIL_DB.prepare(query);
            const results = await queryWithCache(request, statement, "attachment-stats-all", env);
            // Format the size to two decimal places
            return results.map(row => ({
                ...row,
                total_size_mb: row.total_size_mb.toFixed(2)
            }));
        } catch (error) {
            console.error("Failed to get attachment stats:", error);
            return [];
        }
    },
};