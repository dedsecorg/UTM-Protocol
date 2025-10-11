const express = require('express');
const jwt = require('jsonwebtoken');
const rateLimit = require('express-rate-limit');
const helmet = require('helmet');
const { body, param, query, validationResult } = require('express-validator');
const { UTMStorageManager } = require('../../scripts/ai/utm_storage_backends_pro');

const router = express.Router();

// Security middleware for UTM API
router.use(helmet({
  contentSecurityPolicy: {
    directives: {
      defaultSrc: ["'self'"],
      scriptSrc: ["'self'"],
      styleSrc: ["'self'", "'unsafe-inline'"],
      imgSrc: ["'self'", "data:", "https:"],
      connectSrc: ["'self'"],
      fontSrc: ["'self'"],
      objectSrc: ["'none'"],
      mediaSrc: ["'self'"],
      frameSrc: ["'none'"],
    },
  },
  crossOriginEmbedderPolicy: false
}));

// Rate limiting for UTM API
const utmLimiter = rateLimit({
  windowMs: 15 * 60 * 1000, // 15 minutes
  max: 1000, // 1000 requests per window for UTM operations
  message: { error: 'UTM API rate limit exceeded' },
  standardHeaders: true,
  legacyHeaders: false,
  keyGenerator: (req, res) => {
    // Use Authorization header if present, otherwise IP
    if (req.headers.authorization) {
      return req.headers.authorization;
    }
    return req.ip || req.connection?.remoteAddress || '::1';
  }
});

router.use(utmLimiter);

// Initialize UTM Storage Manager
let utmStorageManager = null;

const initializeUTMStorage = () => {
  if (!utmStorageManager) {
    const config = {
      backend_type: 'proprietary',
      primary_backend: 'cloudflare',
      fallback_backends: ['local', 'file'],
      cloudflare_config: {
        account_id: process.env.CLOUDFLARE_ACCOUNT_ID,
        api_token: process.env.CLOUDFLARE_API_TOKEN,
        d1_database_id: process.env.CLOUDFLARE_D1_DATABASE_ID,
        kv_namespace_id: process.env.CLOUDFLARE_KV_NAMESPACE_ID,
        vectorize_index_name: process.env.CLOUDFLARE_VECTORIZE_INDEX_NAME || 'utm-protocol-embeddings'
      },
      local_config: {
        db_path: process.env.UTM_LOCAL_DB_PATH || 'utm_tokens.db'
      },
      file_config: {
        storage_dir: process.env.UTM_FILE_STORAGE_DIR || './utm_tokens'
      },
      encryption_enabled: process.env.UTM_ENCRYPTION_ENABLED !== 'false',
      compression_enabled: process.env.UTM_COMPRESSION_ENABLED !== 'false',
      quantum_safe_enabled: process.env.UTM_QUANTUM_SAFE_ENABLED === 'true'
    };
    
    utmStorageManager = new UTMStorageManager(config);
  }
  return utmStorageManager;
};

// Authentication middleware
const authenticateToken = (req, res, next) => {
  const authHeader = req.headers['authorization'];
  const token = authHeader && authHeader.split(' ')[1]; // Bearer TOKEN

  if (!token) {
    return res.status(401).json({ 
      error: 'Access token required',
      code: 'MISSING_TOKEN'
    });
  }

  jwt.verify(token, process.env.JWT_SECRET, (err, decoded) => {
    if (err) {
      return res.status(403).json({ 
        error: 'Invalid or expired token',
        code: 'INVALID_TOKEN'
      });
    }

    req.user = decoded;
    next();
  });
};

// AI Role validation middleware
const validateAIRole = (requiredRoles = []) => {
  return (req, res, next) => {
    if (!req.user) {
      return res.status(401).json({ 
        error: 'Authentication required',
        code: 'AUTH_REQUIRED'
      });
    }

    const userRole = req.user.role || req.user.ai_role;
    const userRoles = Array.isArray(userRole) ? userRole : [userRole];

    if (requiredRoles.length > 0 && !requiredRoles.some(role => userRoles.includes(role))) {
      return res.status(403).json({ 
        error: 'Insufficient permissions',
        code: 'INSUFFICIENT_PERMISSIONS',
        required: requiredRoles,
        current: userRoles
      });
    }

    next();
  };
};

// Validation error handler
const handleValidationErrors = (req, res, next) => {
  const errors = validationResult(req);
  if (!errors.isEmpty()) {
    return res.status(400).json({
      error: 'Validation failed',
      code: 'VALIDATION_ERROR',
      details: errors.array()
    });
  }
  next();
};

// Health check endpoint
router.get('/health', (req, res) => {
  try {
    const storage = initializeUTMStorage();
    res.json({
      status: 'healthy',
      timestamp: new Date().toISOString(),
      version: '1.0.0',
      storage: {
        backend: storage.config.primary_backend,
        fallbacks: storage.config.fallback_backends
      }
    });
  } catch (error) {
    res.status(503).json({
      status: 'unhealthy',
      error: error.message,
      timestamp: new Date().toISOString()
    });
  }
});

// Create UTM token
router.post('/tokens', 
  authenticateToken,
  validateAIRole(['ai-master-role', 'ai-cpu-role', 'ai-mem-role', 'ai-io-role', 'ai-net-role', 'ai-sec-role', 'ai-mon-role']),
  [
    body('code_owner_id').isString().notEmpty().withMessage('code_owner_id is required'),
    body('context_data').isObject().withMessage('context_data must be an object'),
    body('ttl').optional().isInt({ min: 60, max: 86400 }).withMessage('ttl must be between 60 and 86400 seconds'),
    body('metadata').optional().isObject().withMessage('metadata must be an object')
  ],
  handleValidationErrors,
  async (req, res) => {
    try {
      const { code_owner_id, context_data, ttl = 86400, metadata = {} } = req.body;
      
      const storage = initializeUTMStorage();
      
      // Generate UTM token
      const token_id = `utm_${code_owner_id}_${Date.now()}`;
      const utm_token = {
        id: token_id,
        code_owner_id,
        context_data,
        timestamp: Date.now() / 1000,
        expires_at: (Date.now() / 1000) + ttl,
        status: 'active',
        created_by: req.user.ai_id || req.user.sub,
        metadata: {
          ...metadata,
          ai_role: req.user.role || req.user.ai_role,
          source: 'api'
        }
      };

      const result = await storage.store_utm_token(token_id, utm_token);
      
      if (result.success) {
        res.status(201).json({
          success: true,
          token_id,
          utm_token: {
            id: utm_token.id,
            code_owner_id: utm_token.code_owner_id,
            expires_at: utm_token.expires_at,
            status: utm_token.status
          },
          backend_used: result.backend_used
        });
      } else {
        res.status(500).json({
          success: false,
          error: result.error,
          code: 'STORAGE_ERROR'
        });
      }
    } catch (error) {
      console.error('UTM token creation error:', error);
      res.status(500).json({
        success: false,
        error: 'Internal server error',
        code: 'INTERNAL_ERROR'
      });
    }
  }
);

// Retrieve UTM token
router.get('/tokens/:token_id',
  authenticateToken,
  validateAIRole(['ai-master-role', 'ai-cpu-role', 'ai-mem-role', 'ai-io-role', 'ai-net-role', 'ai-sec-role', 'ai-mon-role']),
  [
    param('token_id').isString().notEmpty().withMessage('token_id is required')
  ],
  handleValidationErrors,
  async (req, res) => {
    try {
      const { token_id } = req.params;
      const storage = initializeUTMStorage();
      
      const result = await storage.retrieve_utm_token(token_id);
      
      if (result.success) {
        res.json({
          success: true,
          utm_token: result.data,
          backend_used: result.backend_used,
          retrieved_at: new Date().toISOString()
        });
      } else {
        if (result.error === 'Token not found') {
          res.status(404).json({
            success: false,
            error: 'UTM token not found',
            code: 'TOKEN_NOT_FOUND'
          });
        } else if (result.error === 'Token expired') {
          res.status(410).json({
            success: false,
            error: 'UTM token expired',
            code: 'TOKEN_EXPIRED'
          });
        } else {
          res.status(500).json({
            success: false,
            error: result.error,
            code: 'STORAGE_ERROR'
          });
        }
      }
    } catch (error) {
      console.error('UTM token retrieval error:', error);
      res.status(500).json({
        success: false,
        error: 'Internal server error',
        code: 'INTERNAL_ERROR'
      });
    }
  }
);

// Transfer UTM token context
router.post('/tokens/:token_id/transfer',
  authenticateToken,
  validateAIRole(['ai-master-role', 'ai-cpu-role', 'ai-mem-role', 'ai-io-role', 'ai-net-role', 'ai-sec-role', 'ai-mon-role']),
  [
    param('token_id').isString().notEmpty().withMessage('token_id is required'),
    body('target_ai_id').isString().notEmpty().withMessage('target_ai_id is required'),
    body('transfer_reason').optional().isString().withMessage('transfer_reason must be a string')
  ],
  handleValidationErrors,
  async (req, res) => {
    try {
      const { token_id } = req.params;
      const { target_ai_id, transfer_reason = 'API transfer' } = req.body;
      const storage = initializeUTMStorage();
      
      // First retrieve the token
      const retrieveResult = await storage.retrieve_utm_token(token_id);
      
      if (!retrieveResult.success) {
        if (retrieveResult.error === 'Token not found') {
          return res.status(404).json({
            success: false,
            error: 'UTM token not found',
            code: 'TOKEN_NOT_FOUND'
          });
        } else if (retrieveResult.error === 'Token expired') {
          return res.status(410).json({
            success: false,
            error: 'UTM token expired',
            code: 'TOKEN_EXPIRED'
          });
        } else {
          return res.status(500).json({
            success: false,
            error: retrieveResult.error,
            code: 'STORAGE_ERROR'
          });
        }
      }

      const utm_token = retrieveResult.data;
      
      // Update token with transfer information
      utm_token.transfer_history = utm_token.transfer_history || [];
      utm_token.transfer_history.push({
        from_ai_id: req.user.ai_id || req.user.sub,
        to_ai_id: target_ai_id,
        transfer_reason,
        timestamp: Date.now() / 1000,
        transferred_by: req.user.ai_id || req.user.sub
      });

      utm_token.current_owner = target_ai_id;
      utm_token.last_transferred = Date.now() / 1000;

      // Store updated token
      const storeResult = await storage.store_utm_token(token_id, utm_token);
      
      if (storeResult.success) {
        res.json({
          success: true,
          transfer_id: `transfer_${Date.now()}`,
          token_id,
          target_ai_id,
          transferred_at: new Date().toISOString(),
          backend_used: storeResult.backend_used
        });
      } else {
        res.status(500).json({
          success: false,
          error: storeResult.error,
          code: 'STORAGE_ERROR'
        });
      }
    } catch (error) {
      console.error('UTM token transfer error:', error);
      res.status(500).json({
        success: false,
        error: 'Internal server error',
        code: 'INTERNAL_ERROR'
      });
    }
  }
);

// Delete UTM token
router.delete('/tokens/:token_id',
  authenticateToken,
  validateAIRole(['ai-master-role', 'ai-cpu-role', 'ai-mem-role', 'ai-io-role', 'ai-net-role', 'ai-sec-role', 'ai-mon-role']),
  [
    param('token_id').isString().notEmpty().withMessage('token_id is required')
  ],
  handleValidationErrors,
  async (req, res) => {
    try {
      const { token_id } = req.params;
      const storage = initializeUTMStorage();
      
      const result = await storage.delete_utm_token(token_id);
      
      if (result.success) {
        res.json({
          success: true,
          token_id,
          deleted_at: new Date().toISOString(),
          backend_used: result.backend_used
        });
      } else {
        res.status(500).json({
          success: false,
          error: result.error,
          code: 'STORAGE_ERROR'
        });
      }
    } catch (error) {
      console.error('UTM token deletion error:', error);
      res.status(500).json({
        success: false,
        error: 'Internal server error',
        code: 'INTERNAL_ERROR'
      });
    }
  }
);

// List UTM tokens
router.get('/tokens',
  authenticateToken,
  validateAIRole(['ai-master-role', 'ai-cpu-role', 'ai-mem-role', 'ai-io-role', 'ai-net-role', 'ai-sec-role', 'ai-mon-role']),
  [
    query('prefix').optional().isString().withMessage('prefix must be a string'),
    query('limit').optional().isInt({ min: 1, max: 1000 }).withMessage('limit must be between 1 and 1000'),
    query('offset').optional().isInt({ min: 0 }).withMessage('offset must be non-negative')
  ],
  handleValidationErrors,
  async (req, res) => {
    try {
      const { prefix = '', limit = 100, offset = 0 } = req.query;
      const storage = initializeUTMStorage();
      
      const result = await storage.list_utm_tokens(prefix);
      
      if (result.success) {
        const tokens = result.data || [];
        const paginatedTokens = tokens.slice(offset, offset + parseInt(limit));
        
        res.json({
          success: true,
          tokens: paginatedTokens,
          pagination: {
            total: tokens.length,
            limit: parseInt(limit),
            offset: parseInt(offset),
            has_more: (offset + parseInt(limit)) < tokens.length
          },
          backend_used: result.backend_used
        });
      } else {
        res.status(500).json({
          success: false,
          error: result.error,
          code: 'STORAGE_ERROR'
        });
      }
    } catch (error) {
      console.error('UTM token listing error:', error);
      res.status(500).json({
        success: false,
        error: 'Internal server error',
        code: 'INTERNAL_ERROR'
      });
    }
  }
);

// Cleanup expired tokens (admin only)
router.post('/cleanup',
  authenticateToken,
  validateAIRole(['ai-master-role']),
  async (req, res) => {
    try {
      const storage = initializeUTMStorage();
      
      const result = await storage.cleanup_expired_tokens();
      
      if (result.success) {
        res.json({
          success: true,
          cleanup_result: result.data,
          cleaned_at: new Date().toISOString(),
          backend_used: result.backend_used
        });
      } else {
        res.status(500).json({
          success: false,
          error: result.error,
          code: 'STORAGE_ERROR'
        });
      }
    } catch (error) {
      console.error('UTM token cleanup error:', error);
      res.status(500).json({
        success: false,
        error: 'Internal server error',
        code: 'INTERNAL_ERROR'
      });
    }
  }
);

// Error handling middleware
router.use((error, req, res, next) => {
  console.error('UTM API Error:', error);
  
  if (error.type === 'entity.parse.failed') {
    return res.status(400).json({
      success: false,
      error: 'Invalid JSON in request body',
      code: 'INVALID_JSON'
    });
  }
  
  if (error.type === 'entity.too.large') {
    return res.status(413).json({
      success: false,
      error: 'Request body too large',
      code: 'PAYLOAD_TOO_LARGE'
    });
  }
  
  res.status(500).json({
    success: false,
    error: 'Internal server error',
    code: 'INTERNAL_ERROR'
  });
});

module.exports = router;
