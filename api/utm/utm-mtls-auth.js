const tls = require('tls');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

/**
 * mTLS Authentication Middleware for UTM Protocol (Open Source Edition)
 * Implements mutual TLS authentication for secure API access
 */

class UTMMTLSManager {
  constructor(options = {}) {
    this.caCertPath = options.caCertPath || process.env.UTM_CA_CERT_PATH || './certs/ca-cert.pem';
    this.serverCertPath = options.serverCertPath || process.env.UTM_SERVER_CERT_PATH || './certs/server-cert.pem';
    this.serverKeyPath = options.serverKeyPath || process.env.UTM_SERVER_KEY_PATH || './certs/server-key.pem';
    this.clientCertPath = options.clientCertPath || process.env.UTM_CLIENT_CERT_PATH || './certs/client-cert.pem';
    this.clientKeyPath = options.clientKeyPath || process.env.UTM_CLIENT_KEY_PATH || './certs/client-key.pem';
    
    // Certificate validation settings
    this.rejectUnauthorized = options.rejectUnauthorized !== false;
    this.requestCert = options.requestCert !== false;
    this.allowPartialTrustChain = options.allowPartialTrustChain || false;
    
    // Certificate cache for performance
    this.certCache = new Map();
    this.cacheTimeout = options.cacheTimeout || 300000; // 5 minutes
    
    // Load certificates
    this.loadCertificates();
  }

  loadCertificates() {
    try {
      // Load CA certificate
      if (fs.existsSync(this.caCertPath)) {
        this.caCert = fs.readFileSync(this.caCertPath, 'utf8');
        console.log('✅ Loaded CA certificate for mTLS');
      } else {
        console.warn('⚠️  CA certificate not found, mTLS will be disabled');
        this.caCert = null;
      }

      // Load server certificates
      if (fs.existsSync(this.serverCertPath) && fs.existsSync(this.serverKeyPath)) {
        this.serverCert = fs.readFileSync(this.serverCertPath, 'utf8');
        this.serverKey = fs.readFileSync(this.serverKeyPath, 'utf8');
        console.log('✅ Loaded server certificates for mTLS');
      } else {
        console.warn('⚠️  Server certificates not found, mTLS will be disabled');
        this.serverCert = null;
        this.serverKey = null;
      }

      // Load client certificates for outbound connections
      if (fs.existsSync(this.clientCertPath) && fs.existsSync(this.clientKeyPath)) {
        this.clientCert = fs.readFileSync(this.clientCertPath, 'utf8');
        this.clientKey = fs.readFileSync(this.clientKeyPath, 'utf8');
        console.log('✅ Loaded client certificates for mTLS');
      } else {
        console.warn('⚠️  Client certificates not found, outbound mTLS will be disabled');
        this.clientCert = null;
        this.clientKey = null;
      }

    } catch (error) {
      console.error('❌ Error loading certificates:', error.message);
      throw new Error(`Failed to load mTLS certificates: ${error.message}`);
    }
  }

  /**
   * Get TLS options for server (HTTPS)
   */
  getServerTLSOptions() {
    if (!this.serverCert || !this.serverKey) {
      return null;
    }

    return {
      key: this.serverKey,
      cert: this.serverCert,
      ca: this.caCert ? [this.caCert] : undefined,
      requestCert: this.requestCert,
      rejectUnauthorized: this.rejectUnauthorized,
      allowPartialTrustChain: this.allowPartialTrustChain,
      // Security options
      secureProtocol: 'TLSv1_2_method',
      ciphers: [
        'ECDHE-RSA-AES256-GCM-SHA384',
        'ECDHE-RSA-AES128-GCM-SHA256',
        'ECDHE-RSA-AES256-SHA384',
        'ECDHE-RSA-AES128-SHA256'
      ].join(':'),
      honorCipherOrder: true
    };
  }

  /**
   * Get TLS options for client connections
   */
  getClientTLSOptions() {
    if (!this.clientCert || !this.clientKey) {
      return null;
    }

    return {
      key: this.clientKey,
      cert: this.clientCert,
      ca: this.caCert ? [this.caCert] : undefined,
      rejectUnauthorized: this.rejectUnauthorized,
      allowPartialTrustChain: this.allowPartialTrustChain,
      // Security options
      secureProtocol: 'TLSv1_2_method',
      ciphers: [
        'ECDHE-RSA-AES256-GCM-SHA384',
        'ECDHE-RSA-AES128-GCM-SHA256',
        'ECDHE-RSA-AES256-SHA384',
        'ECDHE-RSA-AES128-SHA256'
      ].join(':'),
      honorCipherOrder: true
    };
  }

  /**
   * Validate client certificate
   */
  validateClientCertificate(cert) {
    if (!cert) {
      return { valid: false, error: 'No client certificate provided' };
    }

    try {
      // Check if certificate is in cache
      const certFingerprint = crypto.createHash('sha256').update(cert).digest('hex');
      const cached = this.certCache.get(certFingerprint);
      
      if (cached && (Date.now() - cached.timestamp) < this.cacheTimeout) {
        return cached.result;
      }

      // Parse certificate
      const parsedCert = this.parseCertificate(cert);
      
      if (!parsedCert) {
        return { valid: false, error: 'Invalid certificate format' };
      }

      // Check expiration
      const now = new Date();
      if (parsedCert.valid_to < now) {
        return { valid: false, error: 'Certificate expired' };
      }

      // Check if certificate is valid (not before)
      if (parsedCert.valid_from > now) {
        return { valid: false, error: 'Certificate not yet valid' };
      }

      // Extract subject information
      const subject = this.parseSubject(parsedCert.subject);
      
      const result = {
        valid: true,
        subject: subject,
        issuer: parsedCert.issuer,
        serialNumber: parsedCert.serialNumber,
        fingerprint: certFingerprint,
        validFrom: parsedCert.valid_from,
        validTo: parsedCert.valid_to
      };

      // Cache the result
      this.certCache.set(certFingerprint, {
        result,
        timestamp: Date.now()
      });

      return result;

    } catch (error) {
      return { valid: false, error: `Certificate validation failed: ${error.message}` };
    }
  }

  /**
   * Parse X.509 certificate
   */
  parseCertificate(certPem) {
    try {
      // Remove PEM headers and decode
      const certData = certPem
        .replace(/-----BEGIN CERTIFICATE-----/g, '')
        .replace(/-----END CERTIFICATE-----/g, '')
        .replace(/\s/g, '');
      
      const certBuffer = Buffer.from(certData, 'base64');
      
      // Use Node.js crypto to parse the certificate
      const cert = new crypto.X509Certificate(certBuffer);
      
      return {
        subject: cert.subject,
        issuer: cert.issuer,
        serialNumber: cert.serialNumber,
        valid_from: cert.validFrom,
        valid_to: cert.validTo,
        fingerprint: cert.fingerprint
      };
    } catch (error) {
      console.error('Error parsing certificate:', error);
      return null;
    }
  }

  /**
   * Parse certificate subject DN
   */
  parseSubject(subjectDN) {
    const subject = {};
    const parts = subjectDN.split(',');
    
    for (const part of parts) {
      const [key, value] = part.trim().split('=');
      if (key && value) {
        subject[key.toLowerCase()] = value;
      }
    }
    
    return subject;
  }

  /**
   * Extract AI role from certificate subject
   */
  extractAIRole(subject) {
    // Look for AI role in common name or organization
    const cn = subject.cn || '';
    const o = subject.o || '';
    
    // Check for AI role patterns
    const rolePatterns = [
      /ai-master/i,
      /ai-cpu/i,
      /ai-mem/i,
      /ai-io/i,
      /ai-net/i,
      /ai-sec/i,
      /ai-mon/i,
      /ai-orch/i
    ];
    
    for (const pattern of rolePatterns) {
      if (pattern.test(cn) || pattern.test(o)) {
        const match = (cn + ' ' + o).match(pattern);
        return match[0].toLowerCase();
      }
    }
    
    return 'ai-unknown';
  }

  /**
   * Generate certificate fingerprint
   */
  generateFingerprint(cert) {
    return crypto.createHash('sha256').update(cert).digest('hex');
  }

  /**
   * Clear certificate cache
   */
  clearCache() {
    this.certCache.clear();
  }

  /**
   * Get cache statistics
   */
  getCacheStats() {
    return {
      size: this.certCache.size,
      maxAge: this.cacheTimeout,
      entries: Array.from(this.certCache.keys()).map(key => ({
        fingerprint: key,
        timestamp: this.certCache.get(key).timestamp
      }))
    };
  }
}

/**
 * Express middleware for mTLS authentication
 */
const mTLSAuthMiddleware = (options = {}) => {
  const mtlsManager = new UTMMTLSManager(options);
  
  return (req, res, next) => {
    // Check if running over HTTPS with client certificate
    if (!req.connection || !req.connection.getPeerCertificate) {
      return res.status(400).json({
        success: false,
        error: 'mTLS authentication requires HTTPS connection',
        code: 'MTLS_REQUIRED'
      });
    }

    try {
      const clientCert = req.connection.getPeerCertificate(true);
      
      if (!clientCert || Object.keys(clientCert).length === 0) {
        return res.status(401).json({
          success: false,
          error: 'Client certificate required for mTLS authentication',
          code: 'CLIENT_CERT_REQUIRED'
        });
      }

      // Validate certificate
      const validation = mtlsManager.validateClientCertificate(clientCert.raw);
      
      if (!validation.valid) {
        return res.status(403).json({
          success: false,
          error: validation.error,
          code: 'INVALID_CLIENT_CERT'
        });
      }

      // Extract AI role and user information
      const aiRole = mtlsManager.extractAIRole(validation.subject);
      const aiId = validation.subject.cn || validation.subject.ou || 'unknown';
      
      // Attach user information to request
      req.user = {
        ai_id: aiId,
        ai_role: aiRole,
        subject: validation.subject,
        issuer: validation.issuer,
        serialNumber: validation.serialNumber,
        fingerprint: validation.fingerprint,
        auth_method: 'mtls',
        cert_valid_from: validation.validFrom,
        cert_valid_to: validation.validTo
      };

      next();

    } catch (error) {
      console.error('mTLS authentication error:', error);
      return res.status(500).json({
        success: false,
        error: 'mTLS authentication failed',
        code: 'MTLS_ERROR'
      });
    }
  };
};

/**
 * Optional mTLS middleware (fallback to JWT if mTLS not available)
 */
const optionalMTLSAuthMiddleware = (options = {}) => {
  const mtlsManager = new UTMMTLSManager(options);
  
  return (req, res, next) => {
    // Check if mTLS is available
    if (!req.connection || !req.connection.getPeerCertificate) {
      // Fall back to JWT authentication
      return next();
    }

    try {
      const clientCert = req.connection.getPeerCertificate(true);
      
      if (!clientCert || Object.keys(clientCert).length === 0) {
        // No client certificate, fall back to JWT
        return next();
      }

      // Validate certificate
      const validation = mtlsManager.validateClientCertificate(clientCert.raw);
      
      if (!validation.valid) {
        // Invalid certificate, fall back to JWT
        return next();
      }

      // Extract AI role and user information
      const aiRole = mtlsManager.extractAIRole(validation.subject);
      const aiId = validation.subject.cn || validation.subject.ou || 'unknown';
      
      // Attach user information to request
      req.user = {
        ai_id: aiId,
        ai_role: aiRole,
        subject: validation.subject,
        issuer: validation.issuer,
        serialNumber: validation.serialNumber,
        fingerprint: validation.fingerprint,
        auth_method: 'mtls',
        cert_valid_from: validation.validFrom,
        cert_valid_to: validation.validTo
      };

      next();

    } catch (error) {
      console.error('Optional mTLS authentication error:', error);
      // Fall back to JWT authentication
      next();
    }
  };
};

module.exports = {
  UTMMTLSManager,
  mTLSAuthMiddleware,
  optionalMTLSAuthMiddleware
};
