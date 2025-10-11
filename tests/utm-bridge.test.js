const { describe, it, expect, beforeEach, afterEach, jest } = require('@jest/globals');
const WebSocket = require('ws');
const fetch = require('node-fetch');

// Mock modules
jest.mock('ws');
jest.mock('node-fetch');

const { UTMHallucinationBridge } = require('../api/utm/utm-hallucination-bridge.js');
const { MESSAGE_TYPES } = require('../api/utm/utm-message-types.js');

describe('UTM Hallucination Bridge', () => {
  let bridge;
  let mockWebSocket;
  let mockFetch;

  beforeEach(() => {
    // Mock WebSocket
    mockWebSocket = {
      send: jest.fn(),
      close: jest.fn(),
      readyState: WebSocket.OPEN,
      on: jest.fn(),
      addEventListener: jest.fn(),
      removeEventListener: jest.fn()
    };

    WebSocket.mockImplementation(() => mockWebSocket);

    // Mock fetch
    mockFetch = fetch;
    mockFetch.mockResolvedValue({
      ok: true,
      json: () => Promise.resolve({ success: true }),
      status: 200
    });

    bridge = new UTMHallucinationBridge({
      r2Endpoint: 'https://ai-coordinator.workers.dev',
      websocketUrl: 'wss://ai-coordinator.workers.dev'
    });
  });

  afterEach(() => {
    jest.clearAllMocks();
  });

  describe('Initialization', () => {
    it('should initialize with correct configuration', () => {
      expect(bridge.r2Endpoint).toBe('https://ai-coordinator.workers.dev');
      expect(bridge.websocketUrl).toBe('wss://ai-coordinator.workers.dev');
      expect(bridge.aiAgents).toBeInstanceOf(Map);
      expect(bridge.messageQueue).toEqual([]);
    });

    it('should establish WebSocket connection on initialize', async () => {
      await bridge.initialize();

      expect(WebSocket).toHaveBeenCalledWith('wss://ai-coordinator.workers.dev');
      expect(mockWebSocket.on).toHaveBeenCalledWith('open', expect.any(Function));
      expect(mockWebSocket.on).toHaveBeenCalledWith('message', expect.any(Function));
      expect(mockWebSocket.on).toHaveBeenCalledWith('error', expect.any(Function));
      expect(mockWebSocket.on).toHaveBeenCalledWith('close', expect.any(Function));
    });

    it('should handle WebSocket connection errors', async () => {
      const error = new Error('Connection failed');
      mockWebSocket.on.mockImplementation((event, callback) => {
        if (event === 'error') {
          setTimeout(() => callback(error), 0);
        }
      });

      await bridge.initialize();

      expect(bridge.isConnected()).toBe(false);
    });

    it('should process queued messages after connection', async () => {
      const message = { type: 'test', payload: {} };
      bridge.messageQueue.push(message);

      mockWebSocket.on.mockImplementation((event, callback) => {
        if (event === 'open') {
          setTimeout(() => callback(), 0);
        }
      });

      await bridge.initialize();

      expect(mockWebSocket.send).toHaveBeenCalledWith(JSON.stringify(message));
      expect(bridge.messageQueue).toHaveLength(0);
    });
  });

  describe('Message Handling', () => {
    beforeEach(async () => {
      await bridge.initialize();
    });

    it('should send messages when WebSocket is open', () => {
      const message = {
        type: 'hallucination_detection',
        from: 'hallucination-eliminator',
        to: 'ai-coder-1',
        payload: { file: 'test.js', line: 10 }
      };

      bridge.sendMessage(message);

      expect(mockWebSocket.send).toHaveBeenCalledWith(JSON.stringify(message));
    });

    it('should queue messages when WebSocket is closed', () => {
      mockWebSocket.readyState = WebSocket.CLOSED;

      const message = { type: 'test', payload: {} };
      bridge.sendMessage(message);

      expect(mockWebSocket.send).not.toHaveBeenCalled();
      expect(bridge.messageQueue).toContain(message);
    });

    it('should handle hallucination detection messages', async () => {
      const message = {
        type: 'hallucination_detection',
        from: 'hallucination-eliminator',
        to: 'ai-coder-1',
        payload: {
          file: 'test.js',
          line: 10,
          issue: 'placeholder',
          severity: 'high'
        }
      };

      // Mock the message handler
      const messageHandler = mockWebSocket.on.mock.calls.find(
        call => call[0] === 'message'
      )[1];

      await messageHandler(JSON.stringify(message));

      // Should not process this message type (handled by ovx-ai-manager.js)
      expect(mockWebSocket.send).not.toHaveBeenCalled();
    });

    it('should handle code owner response messages', async () => {
      const message = {
        type: 'code_owner_response',
        from: 'ai-coder-1',
        to: 'hallucination-eliminator',
        payload: {
          status: 'in_progress',
          estimated_completion: '2025-01-09T12:00:00Z'
        }
      };

      const messageHandler = mockWebSocket.on.mock.calls.find(
        call => call[0] === 'message'
      )[1];

      await messageHandler(JSON.stringify(message));

      // Should process response and potentially trigger next action
      expect(bridge.aiAgents.has('ai-coder-1')).toBe(true);
    });

    it('should handle clone activation messages', async () => {
      const message = {
        type: 'clone_activation',
        from: 'hallucination-eliminator',
        to: 'ai-coder-1-clone',
        payload: {
          original_owner: 'ai-coder-1',
          task: { file: 'test.js', line: 10 }
        }
      };

      const messageHandler = mockWebSocket.on.mock.calls.find(
        call => call[0] === 'message'
      )[1];

      await messageHandler(JSON.stringify(message));

      expect(bridge.aiAgents.has('ai-coder-1-clone')).toBe(true);
    });

    it('should handle completion notification messages', async () => {
      const message = {
        type: 'completion_notification',
        from: 'ai-coder-1',
        to: 'hallucination-eliminator',
        payload: {
          status: 'completed',
          quality_score: 0.95,
          context_saved: 'r2://context-url'
        }
      };

      const messageHandler = mockWebSocket.on.mock.calls.find(
        call => call[0] === 'message'
      )[1];

      await messageHandler(JSON.stringify(message));

      expect(mockFetch).toHaveBeenCalledWith(
        'https://ai-coordinator.workers.dev/context/save',
        expect.objectContaining({
          method: 'POST',
          headers: { 'Content-Type': 'application/json' }
        })
      );
    });

    it('should handle invalid JSON messages gracefully', async () => {
      const messageHandler = mockWebSocket.on.mock.calls.find(
        call => call[0] === 'message'
      )[1];

      // Should not throw error
      await expect(messageHandler('invalid json')).resolves.not.toThrow();
    });

    it('should handle unknown message types', async () => {
      const message = {
        type: 'unknown_type',
        payload: {}
      };

      const messageHandler = mockWebSocket.on.mock.calls.find(
        call => call[0] === 'message'
      )[1];

      // Should not throw error
      await expect(messageHandler(JSON.stringify(message))).resolves.not.toThrow();
    });
  });

  describe('R2 Integration', () => {
    beforeEach(async () => {
      await bridge.initialize();
    });

    it('should save completion data to R2', async () => {
      const completion = {
        from: 'ai-coder-1',
        payload: {
          context_saved: 'r2://context-url',
          quality_score: 0.95,
          success: true
        }
      };

      await bridge.saveCompletionToR2(completion);

      expect(mockFetch).toHaveBeenCalledWith(
        'https://ai-coordinator.workers.dev/context/save',
        expect.objectContaining({
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: expect.stringContaining('ai-coder-1')
        })
      );
    });

    it('should handle R2 save failures gracefully', async () => {
      mockFetch.mockResolvedValueOnce({
        ok: false,
        status: 500,
        json: () => Promise.resolve({ error: 'R2 save failed' })
      });

      const completion = {
        from: 'ai-coder-1',
        payload: { context_saved: 'r2://context-url' }
      };

      const result = await bridge.saveCompletionToR2(completion);

      expect(result.success).toBe(false);
      expect(result.error).toBe('R2 save failed');
    });

    it('should load context from R2', async () => {
      const codeOwnerId = 'ai-coder-1';
      const mockContext = { context: 'test-context' };

      mockFetch.mockResolvedValueOnce({
        ok: true,
        json: () => Promise.resolve(mockContext)
      });

      const result = await bridge.loadContextFromR2(codeOwnerId);

      expect(mockFetch).toHaveBeenCalledWith(
        'https://ai-coordinator.workers.dev/context/load',
        expect.objectContaining({
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: expect.stringContaining(codeOwnerId)
        })
      );
      expect(result).toEqual(mockContext);
    });
  });

  describe('AI Agent Management', () => {
    beforeEach(async () => {
      await bridge.initialize();
    });

    it('should register AI agents', () => {
      const agent = {
        id: 'ai-coder-1',
        capabilities: ['js', 'python'],
        performance: { success_rate: 0.9 }
      };

      bridge.registerAgent(agent);

      expect(bridge.aiAgents.has('ai-coder-1')).toBe(true);
      expect(bridge.aiAgents.get('ai-coder-1')).toEqual(agent);
    });

    it('should get agent by ID', () => {
      const agent = { id: 'ai-coder-1', capabilities: ['js'] };
      bridge.registerAgent(agent);

      const retrieved = bridge.getAgent('ai-coder-1');
      expect(retrieved).toEqual(agent);
    });

    it('should return null for non-existent agent', () => {
      const retrieved = bridge.getAgent('non-existent');
      expect(retrieved).toBeNull();
    });

    it('should list all agents', () => {
      bridge.registerAgent({ id: 'ai-coder-1', capabilities: ['js'] });
      bridge.registerAgent({ id: 'ai-coder-2', capabilities: ['python'] });

      const agents = bridge.listAgents();
      expect(agents).toHaveLength(2);
      expect(agents).toContain('ai-coder-1');
      expect(agents).toContain('ai-coder-2');
    });

    it('should update agent performance', () => {
      const agent = { id: 'ai-coder-1', performance: { success_rate: 0.8 } };
      bridge.registerAgent(agent);

      bridge.updateAgentPerformance('ai-coder-1', { success_rate: 0.9 });

      const updated = bridge.getAgent('ai-coder-1');
      expect(updated.performance.success_rate).toBe(0.9);
    });
  });

  describe('Connection Management', () => {
    it('should check connection status', () => {
      expect(bridge.isConnected()).toBe(false);

      bridge.websocket = mockWebSocket;
      mockWebSocket.readyState = WebSocket.OPEN;

      expect(bridge.isConnected()).toBe(true);
    });

    it('should reconnect on connection loss', async () => {
      await bridge.initialize();

      // Simulate connection loss
      mockWebSocket.readyState = WebSocket.CLOSED;

      await bridge.reconnect();

      expect(WebSocket).toHaveBeenCalledTimes(2); // Initial + reconnect
    });

    it('should close connection properly', async () => {
      await bridge.initialize();

      bridge.close();

      expect(mockWebSocket.close).toHaveBeenCalled();
    });

    it('should handle reconnection failures', async () => {
      WebSocket.mockImplementationOnce(() => {
        throw new Error('Connection failed');
      });

      await expect(bridge.reconnect()).rejects.toThrow('Connection failed');
    });
  });

  describe('Message Queue Management', () => {
    it('should queue messages when disconnected', () => {
      bridge.websocket = null;

      const message1 = { type: 'test1', payload: {} };
      const message2 = { type: 'test2', payload: {} };

      bridge.sendMessage(message1);
      bridge.sendMessage(message2);

      expect(bridge.messageQueue).toHaveLength(2);
      expect(bridge.messageQueue).toContain(message1);
      expect(bridge.messageQueue).toContain(message2);
    });

    it('should process queue when reconnected', async () => {
      const message1 = { type: 'test1', payload: {} };
      const message2 = { type: 'test2', payload: {} };

      bridge.messageQueue.push(message1, message2);

      await bridge.initialize();

      expect(mockWebSocket.send).toHaveBeenCalledTimes(2);
      expect(mockWebSocket.send).toHaveBeenCalledWith(JSON.stringify(message1));
      expect(mockWebSocket.send).toHaveBeenCalledWith(JSON.stringify(message2));
      expect(bridge.messageQueue).toHaveLength(0);
    });

    it('should limit queue size', () => {
      bridge.maxQueueSize = 3;

      for (let i = 0; i < 5; i++) {
        bridge.sendMessage({ type: `test${i}`, payload: {} });
      }

      expect(bridge.messageQueue).toHaveLength(3);
      expect(bridge.messageQueue[0].type).toBe('test2'); // Oldest messages dropped
    });
  });

  describe('Error Handling', () => {
    it('should handle WebSocket send errors', () => {
      mockWebSocket.send.mockImplementation(() => {
        throw new Error('Send failed');
      });

      const message = { type: 'test', payload: {} };
      
      expect(() => bridge.sendMessage(message)).toThrow('Send failed');
    });

    it('should handle R2 API errors', async () => {
      mockFetch.mockRejectedValue(new Error('Network error'));

      const completion = {
        from: 'ai-coder-1',
        payload: { context_saved: 'r2://context-url' }
      };

      const result = await bridge.saveCompletionToR2(completion);

      expect(result.success).toBe(false);
      expect(result.error).toBe('Network error');
    });

    it('should handle malformed message payloads', async () => {
      const message = {
        type: 'completion_notification',
        from: 'ai-coder-1',
        payload: null // Malformed payload
      };

      const messageHandler = mockWebSocket.on.mock.calls.find(
        call => call[0] === 'message'
      )[1];

      // Should not throw error
      await expect(messageHandler(JSON.stringify(message))).resolves.not.toThrow();
    });
  });

  describe('Message Types Integration', () => {
    it('should use standardized message types', () => {
      expect(MESSAGE_TYPES.HALLUCINATION_DETECTION).toBeDefined();
      expect(MESSAGE_TYPES.CODE_OWNER_RESPONSE).toBeDefined();
      expect(MESSAGE_TYPES.COMPLETION_NOTIFICATION).toBeDefined();

      expect(MESSAGE_TYPES.HALLUCINATION_DETECTION.type).toBe('hallucination_detection');
      expect(MESSAGE_TYPES.CODE_OWNER_RESPONSE.type).toBe('code_owner_response');
      expect(MESSAGE_TYPES.COMPLETION_NOTIFICATION.type).toBe('completion_notification');
    });

    it('should create messages using standard types', () => {
      const detectionMessage = {
        ...MESSAGE_TYPES.HALLUCINATION_DETECTION,
        to: 'ai-coder-1',
        payload: {
          ...MESSAGE_TYPES.HALLUCINATION_DETECTION.payload,
          file: 'test.js',
          line: 10
        }
      };

      expect(detectionMessage.type).toBe('hallucination_detection');
      expect(detectionMessage.from).toBe('hallucination-eliminator');
      expect(detectionMessage.to).toBe('ai-coder-1');
      expect(detectionMessage.payload.file).toBe('test.js');
    });
  });
});
