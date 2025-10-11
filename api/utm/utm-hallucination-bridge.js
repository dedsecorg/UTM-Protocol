#!/usr/bin/env node
/**
 * UTM Protocol Hallucination Bridge
 * WebSocket-based multi-AI coordination for hallucination elimination
 */

const WebSocket = require('ws');
const EventEmitter = require('events');
const fetch = require('node-fetch');

class UTMHallucinationBridge extends EventEmitter {
  constructor(config = {}) {
    super();
    
    this.config = {
      r2Endpoint: config.r2Endpoint || process.env.R2_AI_COORDINATOR_URL || 'https://ai-r2-coordinator.workers.dev',
      websocketUrl: config.websocketUrl || 'wss://ai-r2-coordinator.workers.dev/coordinator/websocket',
      retryInterval: config.retryInterval || 5000,
      maxRetries: config.maxRetries || 5,
      heartbeatInterval: config.heartbeatInterval || 30000,
      ...config
    };
    
    this.websocket = null;
    this.aiAgents = new Map();
    this.activeTasks = new Map();
    this.retryTracking = new Map();
    this.isConnected = false;
    this.reconnectAttempts = 0;
    this.heartbeatTimer = null;
    
    // Message handlers
    this.messageHandlers = {
      'hallucination_detection': this.handleHallucinationDetection.bind(this),
      'code_owner_response': this.handleCodeOwnerResponse.bind(this),
      'clone_activation': this.handleCloneActivation.bind(this),
      'completion_notification': this.handleCompletionNotification.bind(this),
      'ai_agent_register': this.handleAIAgentRegistration.bind(this),
      'ai_agent_unregister': this.handleAIAgentUnregistration.bind(this),
      'error': this.handleError.bind(this),
      'pong': this.handlePong.bind(this)
    };
  }
  
  async initialize() {
    try {
      await this.connect();
      this.startHeartbeat();
      this.emit('initialized');
      console.log('UTM Hallucination Bridge initialized successfully');
    } catch (error) {
      console.error('Failed to initialize UTM Hallucination Bridge:', error);
      this.emit('error', error);
      throw error;
    }
  }
  
  async connect() {
    return new Promise((resolve, reject) => {
      try {
        this.websocket = new WebSocket(this.config.websocketUrl);
        
        this.websocket.on('open', () => {
          console.log('WebSocket connected to R2 AI Coordinator');
          this.isConnected = true;
          this.reconnectAttempts = 0;
          this.emit('connected');
          resolve();
        });
        
        this.websocket.on('message', async (data) => {
          try {
            const message = JSON.parse(data.toString());
            await this.handleMessage(message);
          } catch (error) {
            console.error('Error processing WebSocket message:', error);
            this.emit('message_error', error);
          }
        });
        
        this.websocket.on('close', (code, reason) => {
          console.log(`WebSocket closed: ${code} - ${reason}`);
          this.isConnected = false;
          this.emit('disconnected', { code, reason });
          this.scheduleReconnect();
        });
        
        this.websocket.on('error', (error) => {
          console.error('WebSocket error:', error);
          this.emit('websocket_error', error);
          reject(error);
        });
        
      } catch (error) {
        reject(error);
      }
    });
  }
  
  async handleMessage(message) {
    const handler = this.messageHandlers[message.type];
    if (handler) {
      await handler(message);
    } else {
      console.warn('Unknown message type:', message.type);
    }
  }
  
  async handleHallucinationDetection(message) {
    const detection = message.payload;
    console.log('Received hallucination detection:', detection);
    
    // Store in active tasks
    const taskKey = `${detection.file}:${detection.line}`;
    this.activeTasks.set(taskKey, {
      ...detection,
      receivedAt: new Date().toISOString(),
      status: 'received'
    });
    
    // Find available AI agent
    const availableAgent = this.findAvailableAgent(detection.file);
    
    if (availableAgent) {
      await this.assignToCodeOwner(detection, availableAgent);
    } else {
      // No available agents, try to activate clone
      await this.activateClone(detection);
    }
  }
  
  async handleCodeOwnerResponse(message) {
    const response = message.payload;
    console.log('Received code owner response:', response);
    
    // Update task status
    const taskKey = `${response.file}:${response.line}`;
    const task = this.activeTasks.get(taskKey);
    
    if (task) {
      task.status = response.status;
      task.estimatedCompletion = response.estimated_completion;
      task.contextLoaded = response.context_loaded;
      task.tokensReceived = response.tokens_received;
      this.activeTasks.set(taskKey, task);
    }
    
    this.emit('code_owner_response', response);
  }
  
  async handleCloneActivation(message) {
    const activation = message.payload;
    console.log('Clone activated:', activation);
    
    // Register clone as available agent
    this.aiAgents.set(activation.clone_id, {
      id: activation.clone_id,
      type: 'clone',
      originalOwner: activation.original_owner,
      available: true,
      activatedAt: new Date().toISOString()
    });
    
    this.emit('clone_activated', activation);
  }
  
  async handleCompletionNotification(message) {
    const completion = message.payload;
    console.log('Received completion notification:', completion);
    
    // Save completion to R2
    await this.saveCompletionToR2(completion);
    
    // Update agent status
    const agent = this.aiAgents.get(completion.from);
    if (agent) {
      agent.available = true;
      agent.lastCompletion = new Date().toISOString();
      this.aiAgents.set(completion.from, agent);
    }
    
    // Remove from active tasks
    const taskKey = `${completion.file}:${completion.line}`;
    this.activeTasks.delete(taskKey);
    
    this.emit('completion_notification', completion);
  }
  
  async handleAIAgentRegistration(message) {
    const agent = message.payload;
    console.log('AI agent registered:', agent);
    
    this.aiAgents.set(agent.id, {
      ...agent,
      registeredAt: new Date().toISOString(),
      available: true
    });
    
    this.emit('agent_registered', agent);
  }
  
  async handleAIAgentUnregistration(message) {
    const agentId = message.payload.agentId;
    console.log('AI agent unregistered:', agentId);
    
    this.aiAgents.delete(agentId);
    this.emit('agent_unregistered', agentId);
  }
  
  handleError(message) {
    console.error('Received error from coordinator:', message.message);
    this.emit('coordinator_error', message);
  }
  
  handlePong(message) {
    // Heartbeat response received
    this.emit('pong', message);
  }
  
  async assignToCodeOwner(detection, codeOwner) {
    try {
      // Load context from R2
      const context = await this.loadContextFromR2(codeOwner.id);
      
      // Send assignment message
      const assignmentMessage = {
        type: 'hallucination_detection',
        from: 'hallucination-eliminator',
        to: codeOwner.id,
        payload: {
          ...detection,
          context: context,
          retry_count: detection.retry_count || 1,
          max_retries: detection.max_retries || 5,
          deadline: detection.deadline || new Date(Date.now() + 5 * 60 * 1000).toISOString()
        }
      };
      
      this.sendMessage(assignmentMessage);
      
      // Update task status
      const taskKey = `${detection.file}:${detection.line}`;
      const task = this.activeTasks.get(taskKey);
      if (task) {
        task.status = 'assigned';
        task.assignedTo = codeOwner.id;
        this.activeTasks.set(taskKey, task);
      }
      
      console.log(`Assigned hallucination detection to ${codeOwner.id}`);
      
    } catch (error) {
      console.error('Error assigning to code owner:', error);
      this.emit('assignment_error', error);
    }
  }
  
  async activateClone(detection) {
    try {
      const cloneMessage = {
        type: 'clone_activation',
        from: 'hallucination-eliminator',
        to: 'clone-manager',
        payload: {
          original_owner: detection.codeOwner || 'unknown',
          file: detection.file,
          line: detection.line,
          issue: detection.issue,
          priority: 'high',
          deadline: detection.deadline || new Date(Date.now() + 5 * 60 * 1000).toISOString()
        }
      };
      
      this.sendMessage(cloneMessage);
      console.log('Requested clone activation for hallucination detection');
      
    } catch (error) {
      console.error('Error activating clone:', error);
      this.emit('clone_activation_error', error);
    }
  }
  
  async saveCompletionToR2(completion) {
    try {
      const response = await fetch(`${this.config.r2Endpoint}/coordinator/context/save`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          codeOwnerId: completion.from,
          context: completion.context_saved,
          success: completion.status === 'completed',
          qualityScore: completion.quality_score,
          patternsUsed: completion.learning_data?.patterns_learned || []
        })
      });
      
      if (!response.ok) {
        throw new Error(`Failed to save completion to R2: ${response.statusText}`);
      }
      
      const result = await response.json();
      console.log('Completion saved to R2:', result);
      
    } catch (error) {
      console.error('Error saving completion to R2:', error);
      this.emit('r2_save_error', error);
    }
  }
  
  async loadContextFromR2(codeOwnerId) {
    try {
      const response = await fetch(`${this.config.r2Endpoint}/coordinator/context/load`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ codeOwnerId })
      });
      
      if (!response.ok) {
        throw new Error(`Failed to load context from R2: ${response.statusText}`);
      }
      
      const result = await response.json();
      return result.contexts || [];
      
    } catch (error) {
      console.error('Error loading context from R2:', error);
      return [];
    }
  }
  
  findAvailableAgent(filePath) {
    // Find agents that are available and suitable for the file type
    const fileType = this.getFileType(filePath);
    
    for (const [id, agent] of this.aiAgents) {
      if (agent.available) {
        // Check if agent is suitable for this file type
        if (this.isAgentSuitable(agent, fileType)) {
          return agent;
        }
      }
    }
    
    return null;
  }
  
  getFileType(filePath) {
    const extension = filePath.split('.').pop().toLowerCase();
    const typeMap = {
      'js': 'javascript',
      'ts': 'typescript',
      'py': 'python',
      'java': 'java',
      'cpp': 'cpp',
      'c': 'c',
      'go': 'go',
      'rs': 'rust'
    };
    return typeMap[extension] || 'unknown';
  }
  
  isAgentSuitable(agent, fileType) {
    // Check if agent has capabilities for this file type
    if (agent.capabilities && agent.capabilities.includes(fileType)) {
      return true;
    }
    
    // Default to true if no specific capabilities defined
    return true;
  }
  
  sendMessage(message) {
    if (this.websocket && this.isConnected) {
      this.websocket.send(JSON.stringify(message));
    } else {
      console.error('WebSocket not connected, cannot send message:', message);
      this.emit('send_error', new Error('WebSocket not connected'));
    }
  }
  
  startHeartbeat() {
    this.heartbeatTimer = setInterval(() => {
      if (this.isConnected) {
        this.sendMessage({ type: 'ping', timestamp: new Date().toISOString() });
      }
    }, this.config.heartbeatInterval);
  }
  
  stopHeartbeat() {
    if (this.heartbeatTimer) {
      clearInterval(this.heartbeatTimer);
      this.heartbeatTimer = null;
    }
  }
  
  scheduleReconnect() {
    if (this.reconnectAttempts < this.config.maxRetries) {
      this.reconnectAttempts++;
      const delay = this.config.retryInterval * Math.pow(2, this.reconnectAttempts - 1);
      
      console.log(`Scheduling reconnect attempt ${this.reconnectAttempts} in ${delay}ms`);
      
      setTimeout(() => {
        this.connect().catch(error => {
          console.error('Reconnect failed:', error);
        });
      }, delay);
    } else {
      console.error('Max reconnection attempts reached');
      this.emit('max_reconnect_attempts_reached');
    }
  }
  
  async disconnect() {
    this.stopHeartbeat();
    
    if (this.websocket) {
      this.websocket.close();
      this.websocket = null;
    }
    
    this.isConnected = false;
    this.emit('disconnected');
  }
  
  getStatus() {
    return {
      connected: this.isConnected,
      agents: Array.from(this.aiAgents.values()),
      activeTasks: Array.from(this.activeTasks.values()),
      reconnectAttempts: this.reconnectAttempts
    };
  }
}

// Export for use in other modules
module.exports = { UTMHallucinationBridge };

// CLI usage
if (require.main === module) {
  const bridge = new UTMHallucinationBridge();
  
  bridge.on('initialized', () => {
    console.log('Bridge ready for hallucination detection');
  });
  
  bridge.on('hallucination_detection', (detection) => {
    console.log('Processing hallucination detection:', detection);
  });
  
  bridge.on('error', (error) => {
    console.error('Bridge error:', error);
    process.exit(1);
  });
  
  bridge.initialize().catch(error => {
    console.error('Failed to initialize bridge:', error);
    process.exit(1);
  });
  
  // Graceful shutdown
  process.on('SIGINT', async () => {
    console.log('Shutting down UTM Hallucination Bridge...');
    await bridge.disconnect();
    process.exit(0);
  });
}
