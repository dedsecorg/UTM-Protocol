const request = require('supertest');
const express = require('express');
const jwt = require('jsonwebtoken');

// Import UTM components
const utmApi = require('../api/utm/utm-api');
const { UTMAuthenticationManager } = require('../api/utm/utm-auth');

describe('UTM Protocol Integration Tests', () => {
  let app;
  let authManager;
  let testToken;

  beforeAll(() => {
    // Create test app
    app = express();
    app.use(express.json());
    app.use('/api/utm', utmApi);

    // Initialize auth manager
    authManager = new UTMAuthenticationManager({
      jwtSecret: 'test-secret',
      jwtExpiry: '1h'
    });

    // Generate test token
    const tokenResult = authManager.generateToken('test-ai-id', 'ai-master-role');
    testToken = tokenResult.token;
  });

  describe('Authentication System', () => {
    test('should generate valid JWT token', () => {
      const result = authManager.generateToken('test-ai', 'ai-cpu-role');
      expect(result.success).toBe(true);
      expect(result.token).toBeDefined();
      expect(result.expiresAt).toBeDefined();
    });

    test('should verify valid JWT token', () => {
      const result = authManager.verifyToken(testToken);
      expect(result.success).toBe(true);
      expect(result.aiId).toBe('test-ai-id');
      expect(result.aiRole).toBe('ai-master-role');
    });

    test('should reject invalid JWT token', () => {
      const result = authManager.verifyToken('invalid-token');
      expect(result.success).toBe(false);
      expect(result.code).toBe('INVALID_TOKEN');
    });

    test('should validate API key', () => {
      const result = authManager.validateAPIKey('utm-dev-master-key');
      expect(result.success).toBe(true);
      expect(result.aiRole).toBe('ai-master-role');
    });

    test('should reject invalid API key', () => {
      const result = authManager.validateAPIKey('invalid-key');
      expect(result.success).toBe(false);
      expect(result.code).toBe('INVALID_API_KEY');
    });
  });

  describe('UTM API Endpoints', () => {
    test('should return health status', async () => {
      const response = await request(app)
        .get('/api/utm/health')
        .expect(200);

      expect(response.body.status).toBe('healthy');
      expect(response.body.version).toBeDefined();
    });

    test('should create UTM token with valid authentication', async () => {
      const tokenData = {
        code_owner_id: 'test-owner-123',
        context_data: { test: 'data' },
        ttl: 3600,
        metadata: { description: 'Test token' }
      };

      const response = await request(app)
        .post('/api/utm/tokens')
        .set('Authorization', `Bearer ${testToken}`)
        .send(tokenData)
        .expect(201);

      expect(response.body.success).toBe(true);
      expect(response.body.token_id).toBeDefined();
      expect(response.body.utm_token).toBeDefined();
    });

    test('should reject token creation without authentication', async () => {
      const tokenData = {
        code_owner_id: 'test-owner-123',
        context_data: { test: 'data' }
      };

      const response = await request(app)
        .post('/api/utm/tokens')
        .send(tokenData)
        .expect(401);

      expect(response.body.success).toBe(false);
      expect(response.body.code).toBe('AUTH_REQUIRED');
    });

    test('should retrieve UTM token', async () => {
      // First create a token
      const createResponse = await request(app)
        .post('/api/utm/tokens')
        .set('Authorization', `Bearer ${testToken}`)
        .send({
          code_owner_id: 'test-owner-456',
          context_data: { test: 'retrieve data' }
        })
        .expect(201);

      const tokenId = createResponse.body.token_id;

      // Then retrieve it
      const response = await request(app)
        .get(`/api/utm/tokens/${tokenId}`)
        .set('Authorization', `Bearer ${testToken}`)
        .expect(200);

      expect(response.body.success).toBe(true);
      expect(response.body.utm_token).toBeDefined();
      expect(response.body.utm_token.code_owner_id).toBe('test-owner-456');
    });

    test('should transfer UTM token', async () => {
      // First create a token
      const createResponse = await request(app)
        .post('/api/utm/tokens')
        .set('Authorization', `Bearer ${testToken}`)
        .send({
          code_owner_id: 'test-owner-789',
          context_data: { test: 'transfer data' }
        })
        .expect(201);

      const tokenId = createResponse.body.token_id;

      // Then transfer it
      const response = await request(app)
        .post(`/api/utm/tokens/${tokenId}/transfer`)
        .set('Authorization', `Bearer ${testToken}`)
        .send({
          target_ai_id: 'target-ai-123',
          transfer_reason: 'Test transfer'
        })
        .expect(200);

      expect(response.body.success).toBe(true);
      expect(response.body.target_ai_id).toBe('target-ai-123');
    });

    test('should list UTM tokens', async () => {
      const response = await request(app)
        .get('/api/utm/tokens')
        .set('Authorization', `Bearer ${testToken}`)
        .expect(200);

      expect(response.body.success).toBe(true);
      expect(response.body.tokens).toBeDefined();
      expect(Array.isArray(response.body.tokens)).toBe(true);
    });

    test('should delete UTM token', async () => {
      // First create a token
      const createResponse = await request(app)
        .post('/api/utm/tokens')
        .set('Authorization', `Bearer ${testToken}`)
        .send({
          code_owner_id: 'test-owner-delete',
          context_data: { test: 'delete data' }
        })
        .expect(201);

      const tokenId = createResponse.body.token_id;

      // Then delete it
      const response = await request(app)
        .delete(`/api/utm/tokens/${tokenId}`)
        .set('Authorization', `Bearer ${testToken}`)
        .expect(200);

      expect(response.body.success).toBe(true);
      expect(response.body.token_id).toBe(tokenId);
    });

    test('should cleanup expired tokens', async () => {
      const response = await request(app)
        .post('/api/utm/cleanup')
        .set('Authorization', `Bearer ${testToken}`)
        .expect(200);

      expect(response.body.success).toBe(true);
      expect(response.body.cleanup_result).toBeDefined();
    });
  });

  describe('UTM Token Lifecycle', () => {
    test('should complete full token lifecycle', async () => {
      // 1. Create token
      const createResponse = await request(app)
        .post('/api/utm/tokens')
        .set('Authorization', `Bearer ${testToken}`)
        .send({
          code_owner_id: 'lifecycle-test-owner',
          context_data: { 
            step: 'create',
            data: 'lifecycle test data',
            timestamp: Date.now()
          },
          ttl: 3600,
          metadata: { test: 'lifecycle' }
        })
        .expect(201);

      const tokenId = createResponse.body.token_id;
      expect(tokenId).toBeDefined();

      // 2. Retrieve token
      const retrieveResponse = await request(app)
        .get(`/api/utm/tokens/${tokenId}`)
        .set('Authorization', `Bearer ${testToken}`)
        .expect(200);

      expect(retrieveResponse.body.success).toBe(true);
      expect(retrieveResponse.body.utm_token.code_owner_id).toBe('lifecycle-test-owner');

      // 3. Transfer token
      const transferResponse = await request(app)
        .post(`/api/utm/tokens/${tokenId}/transfer`)
        .set('Authorization', `Bearer ${testToken}`)
        .send({
          target_ai_id: 'lifecycle-target-ai',
          transfer_reason: 'Lifecycle test transfer'
        })
        .expect(200);

      expect(transferResponse.body.success).toBe(true);
      expect(transferResponse.body.target_ai_id).toBe('lifecycle-target-ai');

      // 4. Retrieve token again to verify transfer
      const retrieveAfterTransfer = await request(app)
        .get(`/api/utm/tokens/${tokenId}`)
        .set('Authorization', `Bearer ${testToken}`)
        .expect(200);

      expect(retrieveAfterTransfer.body.success).toBe(true);
      expect(retrieveAfterTransfer.body.utm_token.current_owner).toBe('lifecycle-target-ai');
      expect(retrieveAfterTransfer.body.utm_token.transfer_count).toBeGreaterThan(0);

      // 5. Delete token
      const deleteResponse = await request(app)
        .delete(`/api/utm/tokens/${tokenId}`)
        .set('Authorization', `Bearer ${testToken}`)
        .expect(200);

      expect(deleteResponse.body.success).toBe(true);

      // 6. Verify token is deleted
      const retrieveAfterDelete = await request(app)
        .get(`/api/utm/tokens/${tokenId}`)
        .set('Authorization', `Bearer ${testToken}`)
        .expect(404);

      expect(retrieveAfterDelete.body.success).toBe(false);
      expect(retrieveAfterDelete.body.code).toBe('TOKEN_NOT_FOUND');
    });
  });

  describe('Error Handling', () => {
    test('should handle invalid token ID', async () => {
      const response = await request(app)
        .get('/api/utm/tokens/invalid-token-id')
        .set('Authorization', `Bearer ${testToken}`)
        .expect(404);

      expect(response.body.success).toBe(false);
      expect(response.body.code).toBe('TOKEN_NOT_FOUND');
    });

    test('should handle validation errors', async () => {
      const response = await request(app)
        .post('/api/utm/tokens')
        .set('Authorization', `Bearer ${testToken}`)
        .send({
          // Missing required code_owner_id
          context_data: { test: 'data' }
        })
        .expect(400);

      expect(response.body.success).toBe(false);
      expect(response.body.code).toBe('VALIDATION_ERROR');
    });

    test('should handle insufficient permissions', async () => {
      // Create token with limited role
      const limitedToken = authManager.generateToken('limited-ai', 'ai-mon-role').token;

      const response = await request(app)
        .post('/api/utm/tokens')
        .set('Authorization', `Bearer ${limitedToken}`)
        .send({
          code_owner_id: 'test-owner',
          context_data: { test: 'data' }
        })
        .expect(403);

      expect(response.body.success).toBe(false);
      expect(response.body.code).toBe('INSUFFICIENT_PERMISSIONS');
    });
  });

  describe('Rate Limiting', () => {
    test('should apply rate limiting', async () => {
      // Make multiple requests quickly to trigger rate limiting
      const promises = [];
      for (let i = 0; i < 15; i++) {
        promises.push(
          request(app)
            .get('/api/utm/health')
            .catch(err => err)
        );
      }

      const responses = await Promise.all(promises);
      
      // Some requests should be rate limited
      const rateLimitedResponses = responses.filter(res => 
        res.status === 429 || (res.response && res.response.status === 429)
      );
      
      expect(rateLimitedResponses.length).toBeGreaterThan(0);
    });
  });

  describe('UTM Storage Backend Integration', () => {
    test('should use configured storage backend', async () => {
      const response = await request(app)
        .get('/api/utm/health')
        .expect(200);

      expect(response.body.storage).toBeDefined();
      expect(response.body.storage.backend).toBeDefined();
      expect(response.body.storage.fallbacks).toBeDefined();
    });
  });
});

describe('UTM Protocol Performance Tests', () => {
  let app;
  let testToken;

  beforeAll(() => {
    app = express();
    app.use(express.json());
    app.use('/api/utm', utmApi);

    const authManager = new UTMAuthenticationManager({
      jwtSecret: 'test-secret',
      jwtExpiry: '1h'
    });

    testToken = authManager.generateToken('perf-test-ai', 'ai-master-role').token;
  });

  test('should handle concurrent token creation', async () => {
    const concurrentRequests = 10;
    const promises = [];

    for (let i = 0; i < concurrentRequests; i++) {
      promises.push(
        request(app)
          .post('/api/utm/tokens')
          .set('Authorization', `Bearer ${testToken}`)
          .send({
            code_owner_id: `concurrent-owner-${i}`,
            context_data: { test: `concurrent data ${i}` }
          })
      );
    }

    const responses = await Promise.all(promises);
    
    // All requests should succeed
    responses.forEach(response => {
      expect(response.status).toBe(201);
      expect(response.body.success).toBe(true);
    });
  });

  test('should handle large context data', async () => {
    const largeData = {
      large_array: new Array(1000).fill(0).map((_, i) => ({ id: i, data: `item ${i}` })),
      large_string: 'x'.repeat(10000),
      nested_object: {
        level1: {
          level2: {
            level3: {
              data: 'deep nested data'
            }
          }
        }
      }
    };

    const response = await request(app)
      .post('/api/utm/tokens')
      .set('Authorization', `Bearer ${testToken}`)
      .send({
        code_owner_id: 'large-data-owner',
        context_data: largeData,
        ttl: 3600
      })
      .expect(201);

    expect(response.body.success).toBe(true);
    expect(response.body.token_id).toBeDefined();
  });
});
