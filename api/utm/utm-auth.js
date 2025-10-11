const jwt = require('jsonwebtoken');
const crypto = require('crypto');
const rateLimit = require('express-rate-limit');

/**
 * UTM Authentication Manager
 * Handles JWT token generation, validation, and AI role management for UTM Protocol
 */

class UTMAuthenticationManager {
  constructor(options = {}) {
    this.jwtSecret = options.jwtSecret || process.env.JWT_SECRET || 'utm-default-secret';
    this.jwtExpiry = options.jwtExpiry || process.env.JWT_EXPIRY || '24h';
    this.refreshTokenExpiry = options.refreshTokenExpiry || process.env.REFRESH_TOKEN_EXPIRY || '7d';
    
    // AI role definitions
    this.aiRoles = {
      'ai-master-role': {
        priority: 1,
        description: 'Master AI orchestrator',
        permissions: ['utm:read', 'utm:write', 'utm:transfer', 'utm:delete', 'utm:admin']
      },
      'ai-cpu-role': {
        priority: 2,
        description: 'CPU-intensive AI tasks',
        permissions: ['utm:read', 'utm:write', 'utm:transfer']
      },
      'ai-mem-role': {
        priority: 3,
        description: 'Memory-intensive AI tasks',
        permissions: ['utm:read', 'utm:write', 'utm:transfer']
      },
      'ai-io-role': {
        priority: 4,
        description: 'I/O-intensive AI tasks',
        permissions: ['utm:read', 'utm:write', 'utm:transfer']
      },
      'ai-net-role': {
        priority: 5,
        description: 'Network-intensive AI tasks',
        permissions: ['utm:read', 'utm:write', 'utm:transfer']
      },
      'ai-sec-role': {
        priority: 6,
        description: 'Security-focused AI tasks',
        permissions: ['utm:read', 'utm:write', 'utm:transfer', 'utm:security']
      },
      'ai-mon-role': {
        priority: 7,
        description: 'Monitoring AI tasks',
        permissions: ['utm:read', 'utm:monitor']
      },
      'ai-orch-role': {
        priority: 8,
        description: 'Orchestration AI tasks',
        permissions: ['utm:read', 'utm:write', 'utm:transfer', 'utm:orchestrate']
      }
    };
    
    // API key management
    this.apiKeys = new Map();
    this.initializeDefaultAPIKeys();
    
    // Token blacklist for logout
    this.tokenBlacklist = new Set();
    
    // Rate limiting
    this.rateLimiters = {
      login: rateLimit({
        windowMs: 15 * 60 * 1000, // 15 minutes
        max: 10, // 10 login attempts per window
        message: { error: 'Too many login attempts' },
        standardHeaders: true,
        legacyHeaders: false
      }),
      tokenRefresh: rateLimit({
        windowMs: 15 * 60 * 1000, // 15 minutes
        max: 20, // 20 refresh attempts per window
        message: { error: 'Too many token refresh attempts' },
        standardHeaders: true,
        legacyHeaders: false
      })
    };
  }

  initializeDefaultAPIKeys() {
    // Generate default API keys for development
    const defaultKeys = [
      {
        key: 'utm-dev-master-key',
        name: 'Development Master Key',
        role: 'ai-master-role',
        permissions: ['utm:read', 'utm:write', 'utm:transfer', 'utm:delete', 'utm:admin'],
        expiresAt: null, // Never expires
        createdAt: new Date().toISOString()
      },
      {
        key: 'utm-dev-cpu-key',
        name: 'Development CPU Key',
        role: 'ai-cpu-role',
        permissions: ['utm:read', 'utm:write', 'utm:transfer'],
        expiresAt: null,
        createdAt: new Date().toISOString()
      }
    ];

    defaultKeys.forEach(keyData => {
      this.apiKeys.set(keyData.key, {
        ...keyData,
        lastUsed: null,
        usageCount: 0
      });
    });
  }

  /**
   * Generate JWT token for AI agent
   */
  generateToken(aiId, aiRole, additionalClaims = {}) {
    try {
      const payload = {
        sub: aiId,
        ai_id: aiId,
        ai_role: aiRole,
        role: aiRole, // For compatibility
        iat: Math.floor(Date.now() / 1000),
        exp: Math.floor(Date.now() / 1000) + this.parseExpiry(this.jwtExpiry),
        type: 'access',
        ...additionalClaims
      };

      const token = jwt.sign(payload, this.jwtSecret, {
        algorithm: 'HS256',
        issuer: 'utm-protocol',
        audience: 'ai-agents'
      });

      return {
        success: true,
        token,
        expiresIn: this.jwtExpiry,
        expiresAt: new Date(payload.exp * 1000).toISOString()
      };
    } catch (error) {
      return {
        success: false,
        error: 'Token generation failed',
        details: error.message
      };
    }
  }

  /**
   * Generate refresh token
   */
  generateRefreshToken(aiId, aiRole) {
    try {
      const payload = {
        sub: aiId,
        ai_id: aiId,
        ai_role: aiRole,
        iat: Math.floor(Date.now() / 1000),
        exp: Math.floor(Date.now() / 1000) + this.parseExpiry(this.refreshTokenExpiry),
        type: 'refresh'
      };

      const refreshToken = jwt.sign(payload, this.jwtSecret, {
        algorithm: 'HS256',
        issuer: 'utm-protocol',
        audience: 'ai-agents'
      });

      return {
        success: true,
        refreshToken,
        expiresIn: this.refreshTokenExpiry,
        expiresAt: new Date(payload.exp * 1000).toISOString()
      };
    } catch (error) {
      return {
        success: false,
        error: 'Refresh token generation failed',
        details: error.message
      };
    }
  }

  /**
   * Verify JWT token
   */
  verifyToken(token) {
    try {
      // Check if token is blacklisted
      if (this.tokenBlacklist.has(token)) {
        return {
          success: false,
          error: 'Token has been revoked',
          code: 'TOKEN_REVOKED'
        };
      }

      const decoded = jwt.verify(token, this.jwtSecret, {
        algorithms: ['HS256'],
        issuer: 'utm-protocol',
        audience: 'ai-agents'
      });

      // Validate AI role
      if (!this.aiRoles[decoded.ai_role]) {
        return {
          success: false,
          error: 'Invalid AI role',
          code: 'INVALID_ROLE'
        };
      }

      return {
        success: true,
        payload: decoded,
        aiId: decoded.ai_id,
        aiRole: decoded.ai_role,
        permissions: this.aiRoles[decoded.ai_role].permissions
      };
    } catch (error) {
      if (error.name === 'TokenExpiredError') {
        return {
          success: false,
          error: 'Token expired',
          code: 'TOKEN_EXPIRED'
        };
      } else if (error.name === 'JsonWebTokenError') {
        return {
          success: false,
          error: 'Invalid token',
          code: 'INVALID_TOKEN'
        };
      } else {
        return {
          success: false,
          error: 'Token verification failed',
          code: 'VERIFICATION_ERROR',
          details: error.message
        };
      }
    }
  }

  /**
   * Refresh access token using refresh token
   */
  refreshAccessToken(refreshToken) {
    try {
      const decoded = jwt.verify(refreshToken, this.jwtSecret, {
        algorithms: ['HS256'],
        issuer: 'utm-protocol',
        audience: 'ai-agents'
      });

      if (decoded.type !== 'refresh') {
        return {
          success: false,
          error: 'Invalid token type',
          code: 'INVALID_TOKEN_TYPE'
        };
      }

      // Generate new access token
      const tokenResult = this.generateToken(decoded.ai_id, decoded.ai_role);
      
      if (tokenResult.success) {
        return {
          success: true,
          accessToken: tokenResult.token,
          expiresIn: tokenResult.expiresIn,
          expiresAt: tokenResult.expiresAt
        };
      } else {
        return tokenResult;
      }
    } catch (error) {
      if (error.name === 'TokenExpiredError') {
        return {
          success: false,
          error: 'Refresh token expired',
          code: 'REFRESH_TOKEN_EXPIRED'
        };
      } else {
        return {
          success: false,
          error: 'Refresh token verification failed',
          code: 'REFRESH_VERIFICATION_ERROR',
          details: error.message
        };
      }
    }
  }

  /**
   * Validate API key
   */
  validateAPIKey(apiKey) {
    const keyData = this.apiKeys.get(apiKey);
    
    if (!keyData) {
      return {
        success: false,
        error: 'Invalid API key',
        code: 'INVALID_API_KEY'
      };
    }

    // Check if key is expired
    if (keyData.expiresAt && new Date(keyData.expiresAt) < new Date()) {
      return {
        success: false,
        error: 'API key expired',
        code: 'API_KEY_EXPIRED'
      };
    }

    // Update usage statistics
    keyData.lastUsed = new Date().toISOString();
    keyData.usageCount++;

    return {
      success: true,
      aiId: `api-${apiKey}`,
      aiRole: keyData.role,
      permissions: keyData.permissions,
      keyName: keyData.name
    };
  }

  /**
   * Check if user has required permission
   */
  hasPermission(user, requiredPermission) {
    if (!user || !user.permissions) {
      return false;
    }

    return user.permissions.includes(requiredPermission) || 
           user.permissions.includes('utm:admin');
  }

  /**
   * Check if user has required role
   */
  hasRole(user, requiredRoles) {
    if (!user || !user.aiRole) {
      return false;
    }

    const roles = Array.isArray(requiredRoles) ? requiredRoles : [requiredRoles];
    return roles.includes(user.aiRole);
  }

  /**
   * Revoke token (add to blacklist)
   */
  revokeToken(token) {
    try {
      const decoded = jwt.decode(token);
      if (decoded && decoded.exp) {
        // Only blacklist if token hasn't expired yet
        if (decoded.exp * 1000 > Date.now()) {
          this.tokenBlacklist.add(token);
          return { success: true };
        }
      }
      return { success: false, error: 'Token already expired' };
    } catch (error) {
      return { success: false, error: 'Invalid token format' };
    }
  }

  /**
   * Clean up expired tokens from blacklist
   */
  cleanupBlacklist() {
    const now = Date.now();
    let cleaned = 0;

    for (const token of this.tokenBlacklist) {
      try {
        const decoded = jwt.decode(token);
        if (decoded && decoded.exp && decoded.exp * 1000 < now) {
          this.tokenBlacklist.delete(token);
          cleaned++;
        }
      } catch (error) {
        // Remove invalid tokens
        this.tokenBlacklist.delete(token);
        cleaned++;
      }
    }

    return { cleaned, remaining: this.tokenBlacklist.size };
  }

  /**
   * Generate new API key
   */
  generateAPIKey(name, role, permissions, expiresAt = null) {
    const apiKey = `utm-${crypto.randomBytes(16).toString('hex')}`;
    
    this.apiKeys.set(apiKey, {
      key: apiKey,
      name,
      role,
      permissions,
      expiresAt,
      createdAt: new Date().toISOString(),
      lastUsed: null,
      usageCount: 0
    });

    return {
      success: true,
      apiKey,
      name,
      role,
      permissions,
      expiresAt
    };
  }

  /**
   * Revoke API key
   */
  revokeAPIKey(apiKey) {
    if (this.apiKeys.has(apiKey)) {
      this.apiKeys.delete(apiKey);
      return { success: true };
    }
    return { success: false, error: 'API key not found' };
  }

  /**
   * Get API key statistics
   */
  getAPIKeyStats() {
    const stats = {
      total: this.apiKeys.size,
      active: 0,
      expired: 0,
      byRole: {}
    };

    for (const [key, data] of this.apiKeys) {
      if (data.expiresAt && new Date(data.expiresAt) < new Date()) {
        stats.expired++;
      } else {
        stats.active++;
      }

      if (!stats.byRole[data.role]) {
        stats.byRole[data.role] = 0;
      }
      stats.byRole[data.role]++;
    }

    return stats;
  }

  /**
   * Parse expiry string to seconds
   */
  parseExpiry(expiry) {
    if (typeof expiry === 'number') {
      return expiry;
    }

    const match = expiry.match(/^(\d+)([smhd])$/);
    if (!match) {
      return 86400; // Default to 24 hours
    }

    const value = parseInt(match[1]);
    const unit = match[2];

    switch (unit) {
      case 's': return value;
      case 'm': return value * 60;
      case 'h': return value * 3600;
      case 'd': return value * 86400;
      default: return 86400;
    }
  }

  /**
   * Get rate limiter for specific action
   */
  getRateLimiter(action) {
    return this.rateLimiters[action] || null;
  }

  /**
   * Get AI role information
   */
  getAIRole(role) {
    return this.aiRoles[role] || null;
  }

  /**
   * Get all AI roles
   */
  getAllAIRoles() {
    return this.aiRoles;
  }
}

/**
 * Express middleware for UTM authentication
 */
const utmAuthMiddleware = (requiredPermissions = [], requiredRoles = []) => {
  const authManager = new UTMAuthenticationManager();

  return (req, res, next) => {
    // Check for API key first
    const apiKey = req.headers['x-api-key'] || req.query.api_key;
    if (apiKey) {
      const apiResult = authManager.validateAPIKey(apiKey);
      if (apiResult.success) {
        req.user = {
          ai_id: apiResult.aiId,
          ai_role: apiResult.aiRole,
          permissions: apiResult.permissions,
          auth_method: 'api_key',
          key_name: apiResult.keyName
        };
        return next();
      }
    }

    // Check for JWT token
    const authHeader = req.headers['authorization'];
    const token = authHeader && authHeader.split(' ')[1]; // Bearer TOKEN

    if (!token) {
      return res.status(401).json({
        success: false,
        error: 'Authentication required',
        code: 'AUTH_REQUIRED'
      });
    }

    const tokenResult = authManager.verifyToken(token);
    if (!tokenResult.success) {
      return res.status(401).json({
        success: false,
        error: tokenResult.error,
        code: tokenResult.code
      });
    }

    req.user = {
      ai_id: tokenResult.aiId,
      ai_role: tokenResult.aiRole,
      permissions: tokenResult.permissions,
      auth_method: 'jwt'
    };

    // Check required permissions
    if (requiredPermissions.length > 0) {
      const hasPermission = requiredPermissions.some(permission => 
        authManager.hasPermission(req.user, permission)
      );
      
      if (!hasPermission) {
        return res.status(403).json({
          success: false,
          error: 'Insufficient permissions',
          code: 'INSUFFICIENT_PERMISSIONS',
          required: requiredPermissions,
          current: req.user.permissions
        });
      }
    }

    // Check required roles
    if (requiredRoles.length > 0) {
      const hasRole = authManager.hasRole(req.user, requiredRoles);
      
      if (!hasRole) {
        return res.status(403).json({
          success: false,
          error: 'Insufficient role privileges',
          code: 'INSUFFICIENT_ROLE',
          required: requiredRoles,
          current: req.user.ai_role
        });
      }
    }

    next();
  };
};

module.exports = {
  UTMAuthenticationManager,
  utmAuthMiddleware
};
