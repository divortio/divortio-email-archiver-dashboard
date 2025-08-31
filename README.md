# Email Archive Dashboard

This repository contains a standalone Cloudflare Worker that provides a secure, server-rendered dashboard for monitoring
the **[`divortio-logdo`](https://github.com/divortio/divortio-logdo)** email archiving system.

## Overview

This project is a companion to the `divortio-logdo` email archiver. It is a **read-only** monitoring tool that provides
at-a-glance visibility into the health and performance of your email archiving pipeline. It is designed to be secure,
performant, and easy to deploy.

The dashboard connects directly to the D1 database and Queue created by your `divortio-logdo` instance to display
real-time and historical metrics.

### Features

* **Secure Access**: The entire dashboard is protected by a flexible, optional Basic Auth layer.
* **Server-Side Rendering**: Uses Cloudflare's `HTMLRewriter` to dynamically inject data into a static HTML template on
  the server. This results in a fast, secure application with no public API endpoints.
* **Performance Optimized**: Leverages Cloudflare's Cache API to cache D1 query results at the edge and in the browser,
  reducing database load and improving response times.
* **Rich Metrics**: Displays statistics for queue status, processing throughput, sender volume, and attachment types.
* **Recent Activity Log**: Provides a live-updating table of the most recently archived emails.

---

## Setup and Deployment

This guide assumes you have already successfully deployed
the [`divortio-logdo`](https://github.com/divortio/divortio-logdo) project to your Cloudflare account. The entire
deployment workflow is designed to be managed through GitHub and the Cloudflare UI.

### Part 1: Initial Project Setup

1. **Clone this Repository**:
   ```sh
   git clone [https://github.com/divortio/divortio-email-archiver-dashboard](https://github.com/divortio/divortio-email-archive-dashboard)
   cd divortio-email-archiver-dashboard
   ```

2. **Push to Your Own Private Repository**:
   Create a new, private repository on your GitHub account and push the cloned code to it. Cloudflare will connect to
   this repository for automatic builds and deployments.

3. **Install Dependencies**:
   ```sh
   npm install
   ```

### Part 2: Configuration (`wrangler.toml`)

Before deploying, you must configure the `wrangler.toml` file to connect to your existing `divortio-logdo`
infrastructure. Open the `wrangler.toml` file and modify the following sections:

#### **Routes**

This determines the custom domain where your dashboard will be accessible.

* `pattern`: Replace `"email-archiver.stats.divort.io"` with the subdomain or domain you want to use.

#### **D1 Database Binding**

This connects the dashboard to your email archive's database.

* `database_name`: Ensure this matches the database name used in your `divortio-logdo` project (e.g., `"email-db"`).
* `database_id`: **This is the most important step.** You must replace the placeholder with the actual Database ID of
  your `divortio-logdo` D1 database. You can find this ID in your Cloudflare dashboard under **Workers & Pages -> D1**.

#### **Queue Binding**

This connects the dashboard to your email archive's processing queue to monitor its status.

* `queue_name`: Ensure this matches the name of the queue used by your `divortio-logdo` project (
  e.g., `"email-processing-queue"`).

#### **Environment Variables (`[vars]`)**

* **Authentication**:
    * `AUTH_MODE`: Set to `"basic"` to enable Basic Auth, or `"none"` to disable it (recommended if you plan to use
      Cloudflare Access).
    * `BASIC_AUTH_USER`: If using Basic Auth, set your desired username.
    * `BASIC_AUTH_PASS`: If using Basic Auth, set your desired secure password.
* **Caching**:
    * `EDGE_CACHE_TTL_SECONDS`: The duration (in seconds) that Cloudflare's edge network will cache the data. Defaults
      to 60.
    * `BROWSER_CACHE_TTL_SECONDS`: The duration (in seconds) that a user's local browser will cache the data. Defaults
      to 30.

### Part 3: Deployment via the Cloudflare UI

1. **Navigate to Cloudflare**:
   In the Cloudflare dashboard, go to **Workers & Pages** -> **Create application** -> **Pages** -> **Connect to Git**.

2. **Connect to Your GitHub Repository**:
   Select the new, private GitHub repository you just created for the dashboard.

3. **Configure Build Settings**:
    * **Project name**: `divortio-email-archive-dashboard`
    * **Production branch**: `main`
    * **Framework preset**: `None`
    * **Build command**: `n/a` (leave blank)
    * **Build output directory**: `public`

4. **Save and Deploy**:
   Click **Save and Deploy**. Cloudflare will perform the initial deployment. Because you have
   pre-configured `wrangler.toml`, Cloudflare will automatically use those settings, including the bindings and
   environment variables.

Your dashboard is now live and fully connected to your email archiving system.