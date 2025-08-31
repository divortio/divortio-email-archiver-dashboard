/**
 * @file Cloudflare Worker for serving the Email Archiver Dashboard.
 * @version 1.3.0
 */
import api from './api.mjs';

/**
 * @typedef {import('@cloudflare/workers-types').D1Database} D1Database
 * @typedef {import('@cloudflare/workers-types').Queue} Queue
 * @typedef {import('@cloudflare/workers-types').Fetcher} Fetcher
 */

/**
 * @typedef {object} Env
 * @property {D1Database} EMAIL_DB
 * @property {Queue} EMAIL_QUEUE
 * @property {Fetcher} ASSETS
 * @property {string} AUTH_MODE
 * @property {string} [BASIC_AUTH_USER]
 * @property {string} [BASIC_AUTH_PASS]
 * @property {number} [EDGE_CACHE_TTL_SECONDS]
 * @property {number} [BROWSER_CACHE_TTL_SECONDS]
 */

/**
 * The Basic Auth middleware. Reads credentials from environment variables.
 * @param {import('@cloudflare/workers-types').Request} request
 * @param {Env} env
 * @returns {Response | null} A Response object if auth fails, otherwise null.
 */
function handleBasicAuth(request, env) {
    const user = env.BASIC_AUTH_USER;
    const pass = env.BASIC_AUTH_PASS;

    if (!user || !pass) {
        console.warn("Basic Auth is enabled but credentials are not set in wrangler.toml. Bypassing auth.");
        return null;
    }

    const authHeader = request.headers.get('Authorization');
    if (!authHeader) {
        return new Response('Unauthorized', {status: 401, headers: {'WWW-Authenticate': 'Basic realm="Secure Area"'}});
    }
    try {
        const [scheme, encoded] = authHeader.split(' ');
        if (scheme !== 'Basic' || !encoded) return new Response('Malformed Authorization header', {status: 400});
        const [username, password] = atob(encoded).split(':');
        if (username === user && password === pass) return null; // Success
    } catch (e) { /* fall through to deny */
    }
    return new Response('Invalid credentials', {status: 401});
}

export default {
    /**
     * @param {import('@cloudflare/workers-types').Request} request
     * @param {Env} env
     * @param {import('@cloudflare/workers-types').ExecutionContext} ctx
     */
    async fetch(request, env, ctx) {
        try {
            // --- Authentication ---
            if (env.AUTH_MODE === 'basic') {
                const authResponse = handleBasicAuth(request, env);
                if (authResponse) return authResponse;
            }

            const url = new URL(request.url);

            // --- Routing ---
            if (url.pathname === '/') {
                const templateResponse = await env.ASSETS.fetch(new Request(new URL('/index.html', request.url), request));

                const [
                    queueStats,
                    throughput,
                    recentActivity,
                    processingStats,
                    senderStats,
                    attachmentStats
                ] = await Promise.all([
                    api.getQueueStats(env),
                    api.getThroughput(request, env),
                    api.getRecentActivity(request, env),
                    api.getProcessingStats(request, env),
                    api.getSenderStats(request, env),
                    api.getAttachmentStats(request, env),
                ]);

                return new HTMLRewriter()
                    .on('#queue-count', {
                        element: (el) => {
                            el.setInnerContent(String(queueStats.count));
                        }
                    })
                    .on('#total-processed', {
                        element: (el) => {
                            el.setInnerContent(String(processingStats.total));
                        }
                    })
                    .on('#avg-latency', {
                        element: (el) => {
                            el.setInnerContent(String(processingStats.avg_latency_seconds));
                        }
                    })
                    .on('#sender-stats-body', {
                        element: (el) => {
                            if (senderStats.length === 0) {
                                el.append('<tr><td colspan="2" style="text-align:center;">No data available</td></tr>', {html: true});
                            } else {
                                for (const sender of senderStats) {
                                    el.append(`<tr><td><code>${sender.original_from}</code></td><td>${sender.count}</td></tr>`, {html: true});
                                }
                            }
                        },
                    })
                    .on('#attachment-stats-body', {
                        element: (el) => {
                            if (attachmentStats.length === 0) {
                                el.append('<tr><td colspan="3" style="text-align:center;">No attachments found</td></tr>', {html: true});
                            } else {
                                for (const stat of attachmentStats) {
                                    el.append(`<tr><td><code>*.${stat.file_extension}</code></td><td>${stat.count}</td><td>${stat.total_size_mb} MB</td></tr>`, {html: true});
                                }
                            }
                        },
                    })
                    .on('#recent-activity-body', {
                        element: (el) => {
                            if (recentActivity.length === 0) {
                                el.append('<tr><td colspan="4" style="text-align:center; padding: 1rem;">No recent activity</td></tr>', {html: true});
                            } else {
                                for (const email of recentActivity) {
                                    el.append(`<tr><td>${email.processed_timestamp_et}</td><td><code>${email.original_from}</code></td><td>${email.original_subject}</td><td><code>${email.tags_str}</code></td></tr>`, {html: true});
                                }
                            }
                        },
                    })
                    .on('body', {
                        element: (el) => {
                            const chartData = {
                                labels: throughput.map(item => item.hour),
                                data: throughput.map(item => item.count),
                            };
                            el.append(`<script>window.chartData = ${JSON.stringify(chartData)};</script>`, {html: true});
                        },
                    })
                    .transform(templateResponse);
            }

            return env.ASSETS.fetch(request);
        } catch (error) {
            console.error("A critical error occurred in the dashboard worker:", error);
            return new Response("<h1>Error</h1><p>The dashboard encountered a critical error. Please check the worker logs for more details.</p>", {
                status: 500,
                headers: {'Content-Type': 'text/html'},
            });
        }
    },
};