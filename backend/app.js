const path = require('path');
const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const morgan = require('morgan');

const env = require('./config/env');
const apiRoutes = require('./routes');
const authRoutes = require('./routes/authRoutes');
const userController = require('./controllers/userController');
const { authenticate } = require('./middleware/authMiddleware');
const { requireRoles } = require('./middleware/rbacMiddleware');
const { ROLES } = require('./config/constants');
const { apiLimiter } = require('./middleware/rateLimiter');
const { notFoundHandler, errorHandler } = require('./middleware/errorHandler');

const app = express();

// Trust reverse proxy headers when deployed behind Nginx/Render/Railway
app.set('trust proxy', 1);

// Security headers (CSP configured for fonts, Chart.js, Lucide, and html5-qrcode CDNs)
app.use(
  helmet({
    hsts: env.NODE_ENV === 'production',
    contentSecurityPolicy: {
      directives: {
        defaultSrc: ["'self'"],
        scriptSrc: [
          "'self'",
          'https://cdn.jsdelivr.net',
          'https://unpkg.com',
        ],
        styleSrc: [
          "'self'",
          "'unsafe-inline'",
          'https://fonts.googleapis.com',
        ],
        fontSrc: [
          "'self'",
          'https://fonts.gstatic.com',
          'data:',
        ],
        imgSrc: ["'self'", 'data:', 'blob:'],
        connectSrc: ["'self'", 'ws:', 'wss:'],
        upgradeInsecureRequests: env.NODE_ENV === 'production' ? [] : null,
      },
    },
    crossOriginEmbedderPolicy: false,
  })
);

// Secure CORS policy
app.use(
  cors({
    origin: (origin, callback) => {
      if (!origin || env.CORS_ORIGINS.includes(origin)) {
        return callback(null, true);
      }
      return callback(new Error(`Origin ${origin} not allowed by CORS`));
    },
    credentials: true,
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization'],
  })
);

// Request logging
if (env.NODE_ENV !== 'test') {
  app.use(morgan(env.NODE_ENV === 'production' ? 'combined' : 'dev'));
}

// Body parsers with payload limits
app.use(express.json({ limit: '2mb' }));
app.use(express.urlencoded({ extended: true, limit: '2mb' }));

// Static assets & uploaded media
const frontendDir = path.resolve(__dirname, '../frontend');
const uploadsDir = path.resolve(process.cwd(), env.UPLOAD_DIR);

app.use('/uploads', express.static(uploadsDir));
app.use(express.static(frontendDir));

// Clean route for QR registration URLs: /register?code=LIB-XXXXXXXX
app.get('/register', (req, res) => {
  res.sendFile(path.join(frontendDir, 'register.html'));
});

// API routes
app.use('/api/v1', apiLimiter, apiRoutes);

// Student-to-Admin assignment endpoints mounted at /api/* reusing existing controllers
app.use('/api/auth', apiLimiter, authRoutes);
app.get('/api/admin/join-code', apiLimiter, authenticate, requireRoles(ROLES.LIBRARY_ADMIN), userController.getMyJoinCode);
app.post('/api/admin/registration-qr', apiLimiter, authenticate, requireRoles(ROLES.LIBRARY_ADMIN), userController.generateRegistrationQr);
app.get('/api/admin/students', apiLimiter, authenticate, requireRoles(ROLES.LIBRARY_ADMIN, ROLES.SUPER_ADMIN), userController.listStudents);
app.get('/api/student/my-admin', apiLimiter, authenticate, requireRoles(ROLES.STUDENT), userController.getMyAssignedAdmin);

// 404 for unknown API endpoints
app.use('/api', notFoundHandler);

// Fallback for non-API routes (serve landing page if unknown path or clean HTML navigation)
app.use((req, res) => {
  res.status(404).sendFile(path.join(frontendDir, 'index.html'));
});

// Centralized error handler
app.use(errorHandler);

module.exports = app;

