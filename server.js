const express = require("express");
const cors = require("cors");
const helmet = require("helmet");
const rateLimit = require("express-rate-limit");
const { ipKeyGenerator } = require("express-rate-limit");
const { createServer } = require("http");
const { Server } = require("socket.io");
require("dotenv").config();

const { router: authRouter } = require("./auth/router");
const consolidatedAdmin = require("./api/admin/consolidated-admin");
const customerApi = require("./api/customer/customer-api");
const customerAuthApi = require("./api/customer-auth/customer-auth-api");
const customerPortalApi = require("./api/customer/customer-portal-api");
const customerUsersApi = require("./api/admin/customer-users-api");
const customerUsersAdmin = require("./api/admin/customer-users-admin");
const subscriptionApi = require("./api/subscription/subscription-api");
const shopApi = require("./api/shop/shop-api");
const compatApi = require("./api/compat");
const gameApi = require("./api/game/game-api");
const gameUploader = require("./api/game/uploader");
const { monitoringMiddleware, healthCheck, getMetrics, getAnalytics, getAlerts, acknowledgeAlert } = require("./middleware/monitoring");
const { performanceMonitor, getPerformanceMetrics, resetPerformanceMetrics } = require("./middleware/performance");
const externalTasksApi = require("./server/routes/external-tasks");

// UTM Protocol API routes
const utmApi = require("./api/utm/utm-api");
const { UTMWebSocketServer } = require("./api/utm/utm-websocket");

const app = express();
const server = createServer(app);

const PORT = process.env.SERVICE_PORT || process.env.PORT || 3000;

// Security middleware
app.disable("x-powered-by");
if (process.env.NODE_ENV === "production") {
  app.set("trust proxy", 1);
}
const isDevelopment = process.env.NODE_ENV !== "production";
const CSP_ENABLED = process.env.CSP_ENABLED !== "false"; // Default: enabled

if (CSP_ENABLED) {
  console.log(
    `🛡️  CSP enabled (${isDevelopment ? "development" : "production"} mode)`,
  );
  app.use(
    helmet({
      contentSecurityPolicy: {
        directives: {
          defaultSrc: ["'self'"],
          scriptSrc: isDevelopment
            ? ["'self'", "'unsafe-eval'", "'unsafe-inline'"] // Allow eval for React dev
            : ["'self'"], // Strict for production
          scriptSrcAttr: isDevelopment
            ? ["'unsafe-inline'"] // Allow inline event handlers in development
            : ["'none'"], // Block inline event handlers in production
          styleSrc: ["'self'", "'unsafe-inline'"],
          imgSrc: ["'self'", "data:", "https:"],
          connectSrc: ["'self'", "ws:", "wss:"], // For Socket.io
          fontSrc: ["'self'", "https:"],
          objectSrc: ["'none'"],
          mediaSrc: ["'self'"],
          frameSrc: ["'none'"],
        },
      },
      referrerPolicy: { policy: "no-referrer" },
      hsts: {
        maxAge: 31536000, // 1 year
        includeSubDomains: true,
        preload: true
      },
      noSniff: true,
      xssFilter: true,
    }),
  );
} else {
  console.log("⚠️  CSP disabled - not recommended for production!");
  app.use(
    helmet({
      contentSecurityPolicy: false,
      referrerPolicy: { policy: "no-referrer" },
      hsts: {
        maxAge: 31536000, // 1 year
        includeSubDomains: true,
        preload: true
      },
      noSniff: true,
      xssFilter: true,
    }),
  );
}

// CORS: strict allow-list
const isDev = isDevelopment;
const allowedOrigins = (() => {
  const envUrl = process.env.FRONTEND_URL;
  const dev = ["http://localhost:3000", "http://127.0.0.1:3000", "http://localhost:3002", "http://127.0.0.1:3002", "http://localhost:3003", "http://127.0.0.1:3003"];
  if (isDev) return envUrl ? [...dev, envUrl] : dev;
  const prod = ["https://ov3ride-x.app", "https://www.ov3ride-x.app"]; 
  return envUrl ? [...prod, envUrl] : prod;
})();

app.use(
  cors({
    origin: (origin, callback) => {
      if (!origin) return callback(null, true);
      if (allowedOrigins.includes(origin)) return callback(null, true);
      return callback(new Error("Not allowed by CORS"));
    },
    credentials: false,
  }),
);

// Socket.io setup (after CORS configuration)
const io = new Server(server, {
  cors: {
    origin: allowedOrigins,
    methods: ["GET", "POST"],
  },
});

// Body parsing middleware with enhanced security
app.use(express.json({ limit: "10mb" }));
app.use(express.urlencoded({ extended: true }));

// Enhanced rate limiting for admin endpoints
const adminLimiter = rateLimit({
  windowMs: 15 * 60 * 1000, // 15 minutes
  max: 100, // 100 requests per window
  keyGenerator: (req, res) => {
    // Prefer Authorization token; else use IPv6-aware ipKeyGenerator
    if (req.headers.authorization) return req.headers.authorization;
    const ip = req.ip || req.connection?.remoteAddress || "::1";
    return ipKeyGenerator(ip, 56);
  },
  message: { error: 'Admin rate limit exceeded' },
  standardHeaders: true,
  legacyHeaders: false,
});

// Apply admin rate limiting
app.use('/api/admin', adminLimiter);

// Request logging
app.use((req, res, next) => {
  console.log(`${new Date().toISOString()} - ${req.method} ${req.path}`);
  next();
});

// Performance monitoring middleware
app.use(monitoringMiddleware);

// Enhanced performance monitoring
app.use(performanceMonitor);

// Business metrics tracking
const { businessMetricsMiddleware } = require('./middleware/business-metrics');
// app.use(businessMetricsMiddleware); // TEMPORARILY DISABLED due to recursion issue

// API Routes (must come BEFORE catch-all routes)
// Rate limiting
const generalLimiter = rateLimit({ windowMs: 15 * 60 * 1000, max: 300, standardHeaders: true, legacyHeaders: false });
const loginLimiter = rateLimit({
  windowMs: 10 * 60 * 1000,
  max: 10,
  standardHeaders: true,
  legacyHeaders: false,
  keyGenerator: (req, res) => {
    const ip = req.ip || req.connection?.remoteAddress || "::1";
    const email = (req.body && req.body.email) || "";
    return `${ipKeyGenerator(ip, 56)}:${email}`;
  }
});
app.use("/api/", generalLimiter);
app.use("/api/auth/login", (req, res, next) => { res.set("Cache-Control", "no-store"); next(); }, loginLimiter);
app.use("/api/auth", authRouter);
app.use("/api/customer-auth", customerAuthApi); // Customer authentication API endpoints
app.use("/api/customer-portal", customerPortalApi.router); // Customer portal API endpoints
app.use("/api/subscription", subscriptionApi); // Subscription API routes
app.use("/api/shop", shopApi); // Shop API routes
app.use("/v1", compatApi);
app.use("/v1/game", gameApi);
app.use("/v1/game/uploader", gameUploader);
app.use("/v1/wallet", require("./api/wallet/wallet-api"));
app.use("/api/admin", consolidatedAdmin); // Consolidated admin routes
// app.use("/api/customer", customerApi); // REMOVED - duplicate with customer-portal
app.use("/api/external", externalTasksApi); // External tasks API
app.use("/api/utm", utmApi); // UTM Protocol API routes

// ---- AI Swarm Dashboard data endpoints ----
// Provide lightweight endpoints consumed by the dashboard.
// Meeting rooms are proxied from the meetings service (port 7080 by default).
app.get("/api/ai/meeting-rooms", async (req, res) => {
  try {
    const base = process.env.MEETINGS_BASE || "http://127.0.0.1:7080";
    const response = await fetch(`${base}/api/meetings`);
    if (!response.ok) {
      throw new Error(`Meetings fetch failed with ${response.status}`);
    }
    const rooms = await response.json();
    const data = (Array.isArray(rooms) ? rooms : []).map((r) => ({
      id: r.id,
      name: r.name,
      status: "active",
      description: r.description || "",
      participants: [],
      activeTopics: [],
      createdAt: r.created_at || r.createdAt || new Date().toISOString(),
    }));
    res.json({ data });
  } catch (error) {
    console.error("/api/ai/meeting-rooms error:", error);
    res.status(502).json({ error: "Failed to fetch meeting rooms" });
  }
});

// Tasks endpoint: expose external in-memory tasks (until DB integration is wired)
app.get("/api/ai/tasks", (req, res) => {
  try {
    const tasks = Array.from(global.externalTasks?.values?.() || []);
    res.json({ data: tasks });
  } catch (error) {
    console.error("/api/ai/tasks error:", error);
    res.status(500).json({ error: "Failed to fetch tasks" });
  }
});

// Agents endpoint: placeholder until agent registry is connected
app.get("/api/ai/agents", (_req, res) => {
  res.json({ data: [] });
});

// Admin API routes (must come BEFORE static admin routes)
app.use("/admin/api", authRouter); // Handle /admin/api/* endpoints

// Test route in main server
app.get("/api/test", (req, res) => {
  res.json({ message: "Main server test route working" });
});

// Health check endpoint
app.get("/health", healthCheck);

// Metrics endpoint
app.get("/metrics", getMetrics);

// Advanced analytics endpoints
app.get("/analytics", getAnalytics);
app.get("/alerts", getAlerts);
app.put("/alerts/:alertId/acknowledge", acknowledgeAlert);

// Performance monitoring endpoints
app.get("/v1/performance/metrics", getPerformanceMetrics);
app.post("/v1/performance/reset", resetPerformanceMetrics);

// Load testing endpoint
app.post("/load-test", (req, res) => {
  const { concurrentUsers = 5, requestsPerUser = 10, delayBetweenRequests = 100 } = req.body;
  
  // Validate input
  if (concurrentUsers > 50 || requestsPerUser > 1000) {
    return res.status(400).json({ 
      error: 'Load test parameters too high. Max: 50 users, 1000 requests per user' 
    });
  }
  
  // Start load test in background
  const LoadTester = require('./scripts/load-test');
  const loadTester = new LoadTester({
    baseUrl: `http://localhost:${PORT}`,
    concurrentUsers,
    requestsPerUser,
    delayBetweenRequests
  });
  
  // Run load test asynchronously
  loadTester.run().catch(error => {
    console.error('Load test error:', error);
  });
  
  res.json({ 
    message: 'Load test started',
    config: { concurrentUsers, requestsPerUser, delayBetweenRequests },
    status: 'running'
  });
});

// Analytics dashboard page
app.get("/analytics-dashboard", (req, res) => {
  if (process.env.NODE_ENV === "production") {
    res.sendFile(__dirname + "/frontend/build/analytics-dashboard.html");
  } else {
    res.sendFile(__dirname + "/frontend/public/analytics-dashboard.html");
  }
});

// Static page routes (after API routes)
// Customer login page route
app.get("/login", (req, res) => {
  if (process.env.NODE_ENV === "production") {
    res.sendFile(__dirname + "/frontend/build/customer-login.html");
  } else {
    // In development, serve the static HTML file
    res.sendFile(__dirname + "/frontend/public/customer-login.html");
  }
});

// Admin login page route
app.get("/alogin", (req, res) => {
  if (process.env.NODE_ENV === "production") {
    res.sendFile(__dirname + "/frontend/build/admin-login.html");
  } else {
    // In development, serve the static HTML file
    res.sendFile(__dirname + "/frontend/public/admin-login.html");
  }
});

// Admin dashboard page route (only for browser requests, not API)
app.get("/admin/dashboard", (req, res, next) => {
  // If it has authorization header, it's an API request - pass to router
  if (req.headers.authorization) {
    return next();
  }
  // Redirect browser requests to /admin
  res.redirect("/admin");
});

// Serve static files from React build with cache busting (only for non-API routes)
// In development mode, Vite handles static files, so we only serve build files in production
if (process.env.NODE_ENV === "production") {
  app.use(
    "/static",
    express.static(__dirname + "/frontend/build/static", {
      maxAge: 0,
      etag: false,
      lastModified: false,
    }),
  );
}

// Serve game public files
app.use("/game", express.static(__dirname + "/public/game", {
  maxAge: 300, // 5 minutes cache for game files
  etag: true,
  lastModified: true,
}));

// Admin main page - serve static HTML (MUST come AFTER API routes)
app.get("/admin", (req, res) => {
  if (process.env.NODE_ENV === "production") {
    res.sendFile(__dirname + "/frontend/build/index.html");
  } else {
    // In development, serve static HTML
    res.sendFile(__dirname + "/frontend/public/admin.html");
  }
});

// Admin sub-pages - serve specific static HTML for each section
app.get("/admin/bridge-tasks", (req, res) => {
  if (process.env.NODE_ENV === "production") {
    res.sendFile(__dirname + "/frontend/build/index.html");
  } else {
    // In development, serve specific bridge tasks page
    res.sendFile(__dirname + "/frontend/public/admin-bridge-tasks.html");
  }
});

app.get("/admin/licenses", (req, res) => {
  if (process.env.NODE_ENV === "production") {
    res.sendFile(__dirname + "/frontend/build/index.html");
  } else {
    // In development, serve specific licenses page
    res.sendFile(__dirname + "/frontend/public/admin-licenses.html");
  }
});

app.get("/admin/activity", (req, res) => {
  if (process.env.NODE_ENV === "production") {
    res.sendFile(__dirname + "/frontend/build/index.html");
  } else {
    // In development, serve specific activity page
    res.sendFile(__dirname + "/frontend/public/admin-activity.html");
  }
});

app.get("/admin/security", (req, res) => {
  if (process.env.NODE_ENV === "production") {
    res.sendFile(__dirname + "/frontend/build/index.html");
  } else {
    // In development, serve specific security page
    res.sendFile(__dirname + "/frontend/public/admin-security.html");
  }
});

app.get("/admin/analytics", (req, res) => {
  if (process.env.NODE_ENV === "production") {
    res.sendFile(__dirname + "/frontend/build/index.html");
  } else {
    // In development, serve specific analytics page
    res.sendFile(__dirname + "/frontend/public/admin-analytics.html");
  }
});

app.get("/admin/reports", (req, res) => {
  if (process.env.NODE_ENV === "production") {
    res.sendFile(__dirname + "/frontend/build/index.html");
  } else {
    // In development, serve specific reports page
    res.sendFile(__dirname + "/frontend/public/admin-reports.html");
  }
});

app.get("/admin/remote-pin", (req, res) => {
  if (process.env.NODE_ENV === "production") {
    res.sendFile(__dirname + "/frontend/build/index.html");
  } else {
    // In development, serve specific remote-pin page
    res.sendFile(__dirname + "/frontend/public/admin-remote-pin.html");
  }
});

app.get("/admin/customers", (req, res) => {
  if (process.env.NODE_ENV === "production") {
    res.sendFile(__dirname + "/frontend/build/index.html");
  } else {
    // In development, serve the customer management page
    res.sendFile(__dirname + "/frontend/public/admin-customers.html");
  }
});

// Shop page route
app.get("/shop", (req, res) => {
  if (process.env.NODE_ENV === "production") {
    res.sendFile(__dirname + "/frontend/build/shop.html");
  } else {
    // In development, serve the shop page
    res.sendFile(__dirname + "/frontend/public/shop.html");
  }
});

// UTM Protocol Dashboard page route
app.get("/utm", (req, res) => {
  res.sendFile(__dirname + "/web/utm-dashboard.html");
});

app.get("/admin/users", (req, res) => {
  if (process.env.NODE_ENV === "production") {
    res.sendFile(__dirname + "/frontend/build/index.html");
  } else {
    // In development, serve specific users page
    res.sendFile(__dirname + "/frontend/public/admin-users.html");
  }
});

app.get("/admin/config", (req, res) => {
  if (process.env.NODE_ENV === "production") {
    res.sendFile(__dirname + "/frontend/build/index.html");
  } else {
    // In development, serve specific configuration page
    res.sendFile(__dirname + "/frontend/public/admin-config.html");
  }
});

app.get("/admin/backup", (req, res) => {
  if (process.env.NODE_ENV === "production") {
    res.sendFile(__dirname + "/frontend/build/index.html");
  } else {
    // In development, serve specific backup page
    res.sendFile(__dirname + "/frontend/public/admin-backup.html");
  }
});

// Catch-all for other admin routes
app.get("/admin/*", (req, res) => {
  if (process.env.NODE_ENV === "production") {
    res.sendFile(__dirname + "/frontend/build/index.html");
  } else {
    // In development, serve static HTML
    res.sendFile(__dirname + "/frontend/public/admin.html");
  }
});

// Bridge Agent Installer Download Endpoints
app.get("/api/download/bridge-installer-linux.sh", (req, res) => {
  const installerPath = __dirname + "/modules/bridge/install_bridge.sh";
  res.setHeader("Content-Type", "application/x-sh");
  res.setHeader(
    "Content-Disposition",
    'attachment; filename="overide-bridge-installer-linux.sh"',
  );
  res.sendFile(installerPath);
});

app.get("/api/download/bridge-installer-macos.sh", (req, res) => {
  const installerPath = __dirname + "/modules/bridge/install_bridge.sh";
  res.setHeader("Content-Type", "application/x-sh");
  res.setHeader(
    "Content-Disposition",
    'attachment; filename="overide-bridge-installer-macos.sh"',
  );
  res.sendFile(installerPath);
});

app.get("/api/download/bridge-installer-windows.exe", (req, res) => {
  const installerPath =
    __dirname + "/modules/bridge/Ov3rIDE-X-Bridge-Installer.exe";
  res.setHeader("Content-Type", "application/octet-stream");
  res.setHeader(
    "Content-Disposition",
    'attachment; filename="Ov3rIDE-X-Bridge-Installer.exe"',
  );
  res.sendFile(installerPath);
});

app.get("/api/download/bridge-installer-windows.ps1", (req, res) => {
  const installerPath =
    __dirname + "/modules/bridge/install_bridge_windows.ps1";
  res.setHeader("Content-Type", "application/x-ps1");
  res.setHeader(
    "Content-Disposition",
    'attachment; filename="overide-bridge-installer-windows.ps1"',
  );
  res.sendFile(installerPath);
});

app.get("/api/download/bridge-installer-windows.bat", (req, res) => {
  const installerPath = __dirname + "/modules/bridge/run_installer.bat";
  res.setHeader("Content-Type", "application/x-bat");
  res.setHeader(
    "Content-Disposition",
    'attachment; filename="Ov3rIDE-X-Bridge-Installer.bat"',
  );
  res.sendFile(installerPath);
});

// Serve React app for all other routes (but not API routes)
app.get("*", (req, res, next) => {
  // Skip API routes
  if (req.path.startsWith("/v1/")) {
    return next();
  }
  if (req.path.startsWith("/api/")) {
    return next();
  }

  // Skip admin routes (handled by admin route above)
  if (req.path.startsWith("/admin")) {
    return next();
  }

  if (process.env.NODE_ENV === "production") {
    // Add cache-busting headers
    res.set({
      "Cache-Control": "no-cache, no-store, must-revalidate",
      Pragma: "no-cache",
      Expires: "0",
    });
    res.sendFile(__dirname + "/frontend/build/index.html");
  } else {
    // In development, redirect to Vite dev server
    res.redirect("http://localhost:3001" + req.path);
  }
});

// Socket.io for real-time updates
io.on("connection", (socket) => {
  console.log("Client connected:", socket.id);

  socket.on("disconnect", () => {
    console.log("Client disconnected:", socket.id);
  });

  // Join admin room for real-time dashboard updates
  socket.on("join-admin", (data) => {
    if (
      data.role === "admin" ||
      data.role === "support" ||
      data.role === "owner"
    ) {
      socket.join("admin");
      console.log("User joined admin room:", socket.id);
    }
  });
});

// Make io available to routes
app.set("io", io);

// Initialize UTM WebSocket Server
const utmWebSocketServer = new UTMWebSocketServer({
  port: process.env.UTM_WEBSOCKET_PORT || 8890,
  path: '/utm',
  auth: {
    jwtSecret: process.env.JWT_SECRET,
    jwtExpiry: process.env.JWT_EXPIRY || '24h'
  }
});

// Start UTM WebSocket server
utmWebSocketServer.start(server);

// 404 handler
app.use("*", (req, res) => {
  res.status(404).json({ error: "Endpoint not found" });
});

// Global error handler
app.use((err, req, res, next) => {
  console.error("Global error handler:", err);
  res.status(500).json({
    error: "Internal server error",
    message:
      process.env.NODE_ENV === "development"
        ? err.message
        : "Something went wrong",
  });
});

// Start server only when executed directly (not when imported by tests/tools)
if (require.main === module) {
  server.listen(PORT, () => {
    console.log(`🚀 Ov3rIDE-X Server running on port ${PORT}`);
    console.log(`📊 Health check: http://localhost:${PORT}/health`);
    console.log(`📋 Admin dashboard: http://localhost:${PORT}/admin`);
    console.log(`📖 API docs: swagger.yaml`);
  });
}


// Graceful shutdown
process.on("SIGTERM", () => {
  console.log("SIGTERM received, shutting down gracefully...");
  server.close(() => {
    console.log("Server closed");
    process.exit(0);
  });
});

process.on("SIGINT", () => {
  console.log("SIGINT received, shutting down gracefully...");
  server.close(() => {
    console.log("Server closed");
    process.exit(0);
  });
});
