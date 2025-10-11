const WebSocket = require('ws');
const jwt = require('jsonwebtoken');
const { UTMAuthenticationManager } = require('./utm-auth');

/**
 * UTM WebSocket Server for Real-time Token Synchronization
 * Provides live updates for UTM token operations across AI agents
 */

class UTMWebSocketServer {
  constructor(options = {}) {
    this.port = options.port || process.env.UTM_WEBSOCKET_PORT || 8890;
    this.path = options.path || '/utm';
    this.authManager = new UTMAuthenticationManager(options.auth);
    
    // WebSocket server
    this.wss = null;
    this.clients = new Map(); // clientId -> { ws, user, subscriptions }
    this.subscriptions = new Map(); // topic -> Set of clientIds
    
    // Message types
    this.messageTypes = {
      AUTH: 'auth',
      SUBSCRIBE: 'subscribe',
      UNSUBSCRIBE: 'unsubscribe',
      TOKEN_UPDATE: 'token_update',
      TOKEN_CREATE: 'token_create',
      TOKEN_DELETE: 'token_delete',
      TOKEN_TRANSFER: 'token_transfer',
      PING: 'ping',
      PONG: 'pong',
      ERROR: 'error'
    };
    
    // Heartbeat configuration
    this.heartbeatInterval = options.heartbeatInterval || 30000; // 30 seconds
    this.heartbeatTimeout = options.heartbeatTimeout || 10000; // 10 seconds
    this.heartbeatTimer = null;
    
    // Message queue for offline clients
    this.messageQueue = new Map(); // clientId -> [messages]
    this.maxQueueSize = options.maxQueueSize || 100;
    
    this.logger = options.logger || console;
  }

  /**
   * Start the WebSocket server
   */
  start(server = null) {
    try {
      if (server) {
        this.wss = new WebSocket.Server({ 
          server, 
          path: this.path,
          verifyClient: this.verifyClient.bind(this)
        });
      } else {
        this.wss = new WebSocket.Server({ 
          port: this.port,
          path: this.path,
          verifyClient: this.verifyClient.bind(this)
        });
      }

      this.wss.on('connection', this.handleConnection.bind(this));
      this.startHeartbeat();
      
      this.logger.info(`UTM WebSocket server started on port ${this.port}${this.path}`);
      return true;
    } catch (error) {
      this.logger.error('Failed to start UTM WebSocket server:', error);
      return false;
    }
  }

  /**
   * Stop the WebSocket server
   */
  stop() {
    if (this.heartbeatTimer) {
      clearInterval(this.heartbeatTimer);
    }

    if (this.wss) {
      this.wss.close();
    }

    // Close all client connections
    for (const [clientId, client] of this.clients) {
      if (client.ws.readyState === WebSocket.OPEN) {
        client.ws.close(1000, 'Server shutdown');
      }
    }

    this.clients.clear();
    this.subscriptions.clear();
    this.messageQueue.clear();
    
    this.logger.info('UTM WebSocket server stopped');
  }

  /**
   * Verify client during connection
   */
  verifyClient(info) {
    const url = new URL(info.req.url, `http://${info.req.headers.host}`);
    const token = url.searchParams.get('token');
    const apiKey = url.searchParams.get('api_key');

    if (!token && !apiKey) {
      return false;
    }

    // Validate authentication
    if (apiKey) {
      const result = this.authManager.validateAPIKey(apiKey);
      return result.success;
    } else if (token) {
      const result = this.authManager.verifyToken(token);
      return result.success;
    }

    return false;
  }

  /**
   * Handle new WebSocket connection
   */
  handleConnection(ws, req) {
    const url = new URL(req.url, `http://${req.headers.host}`);
    const token = url.searchParams.get('token');
    const apiKey = url.searchParams.get('api_key');
    
    let user = null;
    
    // Authenticate user
    if (apiKey) {
      const result = this.authManager.validateAPIKey(apiKey);
      if (result.success) {
        user = {
          ai_id: result.aiId,
          ai_role: result.aiRole,
          permissions: result.permissions,
          auth_method: 'api_key'
        };
      }
    } else if (token) {
      const result = this.authManager.verifyToken(token);
      if (result.success) {
        user = {
          ai_id: result.aiId,
          ai_role: result.aiRole,
          permissions: result.permissions,
          auth_method: 'jwt'
        };
      }
    }

    if (!user) {
      ws.close(1008, 'Authentication failed');
      return;
    }

    // Generate client ID
    const clientId = `client_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`;
    
    // Store client information
    this.clients.set(clientId, {
      ws,
      user,
      subscriptions: new Set(),
      lastPing: Date.now(),
      connectedAt: Date.now()
    });

    // Send queued messages if any
    this.sendQueuedMessages(clientId);

    // Set up message handlers
    ws.on('message', (data) => this.handleMessage(clientId, data));
    ws.on('close', () => this.handleDisconnect(clientId));
    ws.on('error', (error) => this.handleError(clientId, error));
    ws.on('pong', () => this.handlePong(clientId));

    // Send welcome message
    this.sendToClient(clientId, {
      type: this.messageTypes.AUTH,
      success: true,
      clientId,
      user: {
        ai_id: user.ai_id,
        ai_role: user.ai_role
      },
      server: {
        version: '1.0.0',
        heartbeatInterval: this.heartbeatInterval
      }
    });

    this.logger.info(`Client connected: ${clientId} (${user.ai_role})`);
  }

  /**
   * Handle incoming message
   */
  handleMessage(clientId, data) {
    try {
      const message = JSON.parse(data);
      const client = this.clients.get(clientId);
      
      if (!client) {
        return;
      }

      // Update last activity
      client.lastPing = Date.now();

      switch (message.type) {
        case this.messageTypes.SUBSCRIBE:
          this.handleSubscribe(clientId, message);
          break;
        case this.messageTypes.UNSUBSCRIBE:
          this.handleUnsubscribe(clientId, message);
          break;
        case this.messageTypes.PING:
          this.handlePing(clientId, message);
          break;
        default:
          this.sendToClient(clientId, {
            type: this.messageTypes.ERROR,
            error: 'Unknown message type',
            originalType: message.type
          });
      }
    } catch (error) {
      this.logger.error(`Error handling message from ${clientId}:`, error);
      this.sendToClient(clientId, {
        type: this.messageTypes.ERROR,
        error: 'Invalid message format'
      });
    }
  }

  /**
   * Handle client subscription
   */
  handleSubscribe(clientId, message) {
    const client = this.clients.get(clientId);
    if (!client) return;

    const { topics } = message;
    if (!Array.isArray(topics)) {
      this.sendToClient(clientId, {
        type: this.messageTypes.ERROR,
        error: 'Topics must be an array'
      });
      return;
    }

    const subscribedTopics = [];
    
    for (const topic of topics) {
      // Validate topic format and permissions
      if (!this.validateTopicAccess(client, topic)) {
        continue;
      }

      // Add to client subscriptions
      client.subscriptions.add(topic);
      
      // Add to topic subscriptions
      if (!this.subscriptions.has(topic)) {
        this.subscriptions.set(topic, new Set());
      }
      this.subscriptions.get(topic).add(clientId);
      
      subscribedTopics.push(topic);
    }

    this.sendToClient(clientId, {
      type: this.messageTypes.SUBSCRIBE,
      success: true,
      subscribedTopics
    });

    this.logger.info(`Client ${clientId} subscribed to topics: ${subscribedTopics.join(', ')}`);
  }

  /**
   * Handle client unsubscription
   */
  handleUnsubscribe(clientId, message) {
    const client = this.clients.get(clientId);
    if (!client) return;

    const { topics } = message;
    if (!Array.isArray(topics)) {
      this.sendToClient(clientId, {
        type: this.messageTypes.ERROR,
        error: 'Topics must be an array'
      });
      return;
    }

    const unsubscribedTopics = [];
    
    for (const topic of topics) {
      // Remove from client subscriptions
      client.subscriptions.delete(topic);
      
      // Remove from topic subscriptions
      if (this.subscriptions.has(topic)) {
        this.subscriptions.get(topic).delete(clientId);
        if (this.subscriptions.get(topic).size === 0) {
          this.subscriptions.delete(topic);
        }
      }
      
      unsubscribedTopics.push(topic);
    }

    this.sendToClient(clientId, {
      type: this.messageTypes.UNSUBSCRIBE,
      success: true,
      unsubscribedTopics
    });

    this.logger.info(`Client ${clientId} unsubscribed from topics: ${unsubscribedTopics.join(', ')}`);
  }

  /**
   * Handle ping message
   */
  handlePing(clientId, message) {
    this.sendToClient(clientId, {
      type: this.messageTypes.PONG,
      timestamp: Date.now()
    });
  }

  /**
   * Handle pong response
   */
  handlePong(clientId) {
    const client = this.clients.get(clientId);
    if (client) {
      client.lastPing = Date.now();
    }
  }

  /**
   * Handle client disconnect
   */
  handleDisconnect(clientId) {
    const client = this.clients.get(clientId);
    if (!client) return;

    // Remove from all subscriptions
    for (const topic of client.subscriptions) {
      if (this.subscriptions.has(topic)) {
        this.subscriptions.get(topic).delete(clientId);
        if (this.subscriptions.get(topic).size === 0) {
          this.subscriptions.delete(topic);
        }
      }
    }

    this.clients.delete(clientId);
    this.logger.info(`Client disconnected: ${clientId}`);
  }

  /**
   * Handle client error
   */
  handleError(clientId, error) {
    this.logger.error(`Client error ${clientId}:`, error);
    this.handleDisconnect(clientId);
  }

  /**
   * Validate topic access for client
   */
  validateTopicAccess(client, topic) {
    // Basic topic format validation
    if (typeof topic !== 'string' || topic.length === 0) {
      return false;
    }

    // Check permissions based on topic
    if (topic.startsWith('utm:tokens:')) {
      return this.authManager.hasPermission(client.user, 'utm:read');
    } else if (topic.startsWith('utm:admin:')) {
      return this.authManager.hasPermission(client.user, 'utm:admin');
    } else if (topic.startsWith('utm:monitor:')) {
      return this.authManager.hasPermission(client.user, 'utm:monitor');
    }

    // Allow general topics
    return topic.startsWith('utm:');
  }

  /**
   * Send message to specific client
   */
  sendToClient(clientId, message) {
    const client = this.clients.get(clientId);
    if (!client || client.ws.readyState !== WebSocket.OPEN) {
      // Queue message for offline client
      this.queueMessage(clientId, message);
      return false;
    }

    try {
      client.ws.send(JSON.stringify(message));
      return true;
    } catch (error) {
      this.logger.error(`Error sending message to ${clientId}:`, error);
      this.queueMessage(clientId, message);
      return false;
    }
  }

  /**
   * Broadcast message to all subscribers of a topic
   */
  broadcastToTopic(topic, message) {
    const subscribers = this.subscriptions.get(topic);
    if (!subscribers) return 0;

    let sentCount = 0;
    for (const clientId of subscribers) {
      if (this.sendToClient(clientId, message)) {
        sentCount++;
      }
    }

    return sentCount;
  }

  /**
   * Broadcast UTM token event
   */
  broadcastTokenEvent(eventType, tokenData) {
    const message = {
      type: `token_${eventType}`,
      timestamp: Date.now(),
      data: tokenData
    };

    // Broadcast to general token topic
    const generalCount = this.broadcastToTopic('utm:tokens', message);
    
    // Broadcast to specific token topic
    const specificCount = this.broadcastToTopic(`utm:tokens:${tokenData.id}`, message);
    
    // Broadcast to code owner topic
    if (tokenData.code_owner_id) {
      this.broadcastToTopic(`utm:tokens:owner:${tokenData.code_owner_id}`, message);
    }

    this.logger.info(`Broadcasted token ${eventType} to ${generalCount + specificCount} clients`);
    return generalCount + specificCount;
  }

  /**
   * Queue message for offline client
   */
  queueMessage(clientId, message) {
    if (!this.messageQueue.has(clientId)) {
      this.messageQueue.set(clientId, []);
    }

    const queue = this.messageQueue.get(clientId);
    if (queue.length >= this.maxQueueSize) {
      queue.shift(); // Remove oldest message
    }

    queue.push({
      ...message,
      queuedAt: Date.now()
    });
  }

  /**
   * Send queued messages to client
   */
  sendQueuedMessages(clientId) {
    const queue = this.messageQueue.get(clientId);
    if (!queue || queue.length === 0) return;

    let sentCount = 0;
    for (const message of queue) {
      if (this.sendToClient(clientId, message)) {
        sentCount++;
      }
    }

    if (sentCount > 0) {
      this.messageQueue.delete(clientId);
      this.logger.info(`Sent ${sentCount} queued messages to ${clientId}`);
    }
  }

  /**
   * Start heartbeat mechanism
   */
  startHeartbeat() {
    this.heartbeatTimer = setInterval(() => {
      const now = Date.now();
      const timeoutThreshold = now - this.heartbeatTimeout;

      for (const [clientId, client] of this.clients) {
        if (client.lastPing < timeoutThreshold) {
          // Client hasn't responded to ping, close connection
          this.logger.warn(`Client ${clientId} timed out, closing connection`);
          client.ws.close(1001, 'Heartbeat timeout');
          this.handleDisconnect(clientId);
        } else {
          // Send ping
          this.sendToClient(clientId, {
            type: this.messageTypes.PING,
            timestamp: now
          });
        }
      }
    }, this.heartbeatInterval);
  }

  /**
   * Get server statistics
   */
  getStats() {
    const stats = {
      connectedClients: this.clients.size,
      totalSubscriptions: Array.from(this.subscriptions.values()).reduce((sum, set) => sum + set.size, 0),
      queuedMessages: Array.from(this.messageQueue.values()).reduce((sum, queue) => sum + queue.length, 0),
      topics: Array.from(this.subscriptions.keys()),
      uptime: Date.now() - (this.startTime || Date.now())
    };

    // Add client details
    stats.clients = Array.from(this.clients.entries()).map(([clientId, client]) => ({
      clientId,
      aiRole: client.user.ai_role,
      subscriptions: Array.from(client.subscriptions),
      connectedAt: client.connectedAt,
      lastPing: client.lastPing
    }));

    return stats;
  }
}

module.exports = {
  UTMWebSocketServer
};
