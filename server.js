const path = require('path');
const express = require('express');
const helmet = require('helmet');
const cookieParser = require('cookie-parser');
const rateLimit = require('express-rate-limit');
const config = require('./src/config/env');
const { getDb } = require('./src/db/database');
const { seedDatabase } = require('./src/db/seed');
const { extractToken, loadUserFromToken } = require('./src/middleware/auth');

const authRoutes = require('./src/routes/auth');
const studentRoutes = require('./src/routes/student');
const adminRoutes = require('./src/routes/admin');

function createApp() {
  const app = express();
  app.set('trust proxy', 1);

  app.use(
    helmet({
      contentSecurityPolicy: {
        directives: {
          defaultSrc: ["'self'"],
          scriptSrc: ["'self'", "'unsafe-inline'"],
          styleSrc: ["'self'", "'unsafe-inline'", 'https://fonts.googleapis.com'],
          fontSrc: ["'self'", 'https://fonts.gstatic.com', 'data:'],
          imgSrc: ["'self'", 'data:', 'blob:'],
          frameSrc: ["'self'", 'https://www.youtube.com', 'https://www.youtube-nocookie.com'],
          connectSrc: ["'self'"],
          objectSrc: ["'self'"],
        },
      },
    })
  );

  app.use(express.json({ limit: '2mb' }));
  app.use(express.urlencoded({ extended: true, limit: '2mb' }));
  app.use(cookieParser());

  // Rate limit authentication attempts
  const authLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    max: config.NODE_ENV === 'test' ? 500 : 60,
    standardHeaders: true,
    legacyHeaders: false,
    message: { success: false, error: 'Too many authentication attempts. Please try again later.' },
  });

  app.use('/api/auth/login', authLimiter);
  app.use('/api/auth/admin/login', authLimiter);
  app.use('/api/auth/register', authLimiter);

  // Health check
  app.get('/api/health', (_req, res) => {
    res.json({ success: true, status: 'ok', time: new Date().toISOString() });
  });

  // API Routes
  app.use('/api/auth', authRoutes);
  app.use('/api/student', studentRoutes);
  app.use('/api/admin', adminRoutes);

  // Serve static portal assets (CSS, JS, Aurora University images)
  app.use('/assets', express.static(path.join(config.ROOT_DIR, 'public', 'assets')));
  app.use('/css', express.static(path.join(config.ROOT_DIR, 'public', 'css')));
  app.use('/js', express.static(path.join(config.ROOT_DIR, 'public', 'js')));

  // Preserve original snapshot read-only under /legacy-snapshot
  app.use('/legacy-snapshot', express.static(path.join(config.ROOT_DIR, 'www.sidus.net')));

  const publicDir = path.join(config.ROOT_DIR, 'public');

  // --- Server-side Page Guards ---
  app.get('/', (req, res) => {
    const user = loadUserFromToken(extractToken(req));
    if (user?.role === 'admin') return res.redirect('/admin');
    if (user?.role === 'student') return res.redirect('/dashboard');
    return res.redirect('/login');
  });

  app.get('/login', (req, res) => {
    const user = loadUserFromToken(extractToken(req));
    if (user?.role === 'admin') return res.redirect('/admin');
    if (user?.role === 'student') return res.redirect('/dashboard');
    res.setHeader('Cache-Control', 'no-store');
    return res.sendFile(path.join(publicDir, 'login.html'));
  });

  app.get('/register', (req, res) => {
    const user = loadUserFromToken(extractToken(req));
    if (user?.role === 'admin') return res.redirect('/admin');
    if (user?.role === 'student') return res.redirect('/dashboard');
    res.setHeader('Cache-Control', 'no-store');
    return res.sendFile(path.join(publicDir, 'register.html'));
  });

  // Student Portal (Protected)
  app.get(['/dashboard', '/dashboard/*'], (req, res) => {
    const user = loadUserFromToken(extractToken(req));
    if (!user) return res.redirect('/login');
    if (user.role === 'admin') return res.redirect('/admin');
    res.setHeader('Cache-Control', 'no-store');
    return res.sendFile(path.join(publicDir, 'student.html'));
  });

  // Dedicated Private Admin Login Page
  app.get('/admin/login', (req, res) => {
    const user = loadUserFromToken(extractToken(req));
    if (user?.role === 'admin') return res.redirect('/admin');
    res.setHeader('Cache-Control', 'no-store');
    return res.sendFile(path.join(publicDir, 'admin-login.html'));
  });

  // Private Owner Admin Portal (Strictly Server-Protected)
  app.get(['/admin', '/admin/*'], (req, res) => {
    const user = loadUserFromToken(extractToken(req));
    if (!user) {
      return res.redirect('/admin/login');
    }
    if (user.role !== 'admin') {
      return res.redirect('/dashboard?error=unauthorized_admin');
    }
    res.setHeader('Cache-Control', 'no-store');
    return res.sendFile(path.join(publicDir, 'admin.html'));
  });

  // API 404 handler
  app.use('/api', (_req, res) => {
    res.status(404).json({ success: false, error: 'API endpoint not found.' });
  });

  // Fallback for unknown web routes
  app.use((_req, res) => {
    res.status(404).sendFile(path.join(publicDir, '404.html'));
  });

  // Centralized error handler
  app.use((err, _req, res, _next) => {
    console.error('[Unhandled Server Error]', err);
    res.status(500).json({ success: false, error: 'Internal server error.' });
  });

  return app;
}

async function startServer(port = config.PORT) {
  getDb();
  await seedDatabase();
  const app = createApp();
  return new Promise((resolve) => {
    const server = app.listen(port, () => {
      console.log(`\nAurora Sidus Study Portal running at http://localhost:${port}`);
      console.log(`  Student Portal : http://localhost:${port}/login`);
      console.log(`  Admin Portal   : http://localhost:${port}/admin/login\n`);
      resolve(server);
    });
  });
}

if (require.main === module) {
  startServer().catch((err) => {
    console.error('Failed to start server:', err);
    process.exit(1);
  });
}

module.exports = { createApp, startServer };
