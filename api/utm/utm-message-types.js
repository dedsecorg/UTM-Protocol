#!/usr/bin/env node
/**
 * UTM Protocol Message Types for Hallucination Elimination System
 * Standardized message formats for multi-AI coordination
 */

const MESSAGE_TYPES = {
  // Hallucination Detection Messages
  HALLUCINATION_DETECTION: {
    type: 'hallucination_detection',
    from: 'hallucination-eliminator',
    to: 'code-owner-id',
    payload: {
      file: 'path/to/file.js',
      line: 42,
      issue: 'placeholder',
      severity: 'high',
      context: 'r2://context-url',
      retry_count: 1,
      max_retries: 5,
      deadline: '2025-01-09T22:05:00Z',
      codeOwner: 'ai-coder-1',
      clone: null
    }
  },
  
  CODE_OWNER_RESPONSE: {
    type: 'code_owner_response',
    from: 'code-owner-id',
    to: 'hallucination-eliminator',
    payload: {
      file: 'path/to/file.js',
      line: 42,
      status: 'in_progress',
      estimated_completion: '2025-01-09T22:03:00Z',
      context_loaded: true,
      tokens_received: true,
      progress: 0.5,
      current_approach: 'ml_prediction'
    }
  },
  
  COMPLETION_NOTIFICATION: {
    type: 'completion_notification',
    from: 'code-owner-id',
    to: 'hallucination-eliminator',
    payload: {
      file: 'path/to/file.js',
      line: 42,
      status: 'completed',
      quality_score: 0.95,
      context_saved: 'r2://ai-hallucination/contexts/ai-coder-1/xyz.json',
      learning_data: {
        patterns_learned: 3,
        success_rate: 0.92,
        completion_time: 120,
        ml_confidence: 0.88
      },
      code_changes: {
        lines_added: 15,
        lines_removed: 3,
        files_modified: 1
      }
    }
  },
  
  // Clone Management Messages
  CLONE_ACTIVATION: {
    type: 'clone_activation',
    from: 'hallucination-eliminator',
    to: 'clone-manager',
    payload: {
      original_owner: 'ai-coder-1',
      clone_id: 'ai-coder-1-clone',
      file: 'path/to/file.js',
      line: 42,
      issue: 'placeholder',
      priority: 'high',
      deadline: '2025-01-09T22:05:00Z',
      context: 'r2://ai-hallucination/contexts/ai-coder-1/xyz.json'
    }
  },
  
  CLONE_RESPONSE: {
    type: 'clone_response',
    from: 'ai-coder-1-clone',
    to: 'hallucination-eliminator',
    payload: {
      clone_id: 'ai-coder-1-clone',
      original_owner: 'ai-coder-1',
      status: 'activated',
      available: true,
      context_loaded: true,
      estimated_completion: '2025-01-09T22:04:00Z'
    }
  },
  
  // AI Agent Management Messages
  AI_AGENT_REGISTER: {
    type: 'ai_agent_register',
    from: 'ai-agent',
    to: 'hallucination-eliminator',
    payload: {
      id: 'ai-coder-1',
      type: 'code_owner',
      capabilities: ['javascript', 'typescript', 'python'],
      available: true,
      max_concurrent_tasks: 3,
      current_tasks: 0,
      performance_metrics: {
        success_rate: 0.92,
        avg_completion_time: 180,
        quality_score: 0.88
      }
    }
  },
  
  AI_AGENT_UNREGISTER: {
    type: 'ai_agent_unregister',
    from: 'ai-agent',
    to: 'hallucination-eliminator',
    payload: {
      agentId: 'ai-coder-1',
      reason: 'shutdown',
      graceful: true
    }
  },
  
  // R2 Storage Messages
  R2_CONTEXT_SAVE: {
    type: 'r2_context_save',
    from: 'code-owner-id',
    to: 'r2-coordinator',
    payload: {
      codeOwnerId: 'ai-coder-1',
      context: {
        conversation_history: [],
        code_context: {},
        patterns_used: [],
        ml_predictions: {}
      },
      success: true,
      qualityScore: 0.95,
      patternsUsed: ['TODO', 'FIXME'],
      timestamp: '2025-01-09T22:04:00Z'
    }
  },
  
  R2_CONTEXT_LOAD: {
    type: 'r2_context_load',
    from: 'code-owner-id',
    to: 'r2-coordinator',
    payload: {
      codeOwnerId: 'ai-coder-1',
      limit: 10,
      includePatterns: true,
      includeMLData: true
    }
  },
  
  // ML Learning Messages
  ML_PATTERN_SAVE: {
    type: 'ml_pattern_save',
    from: 'ml-engine',
    to: 'r2-coordinator',
    payload: {
      patterns: {
        'TODO': { effectiveness: 0.92, usage_count: 150 },
        'FIXME': { effectiveness: 0.88, usage_count: 89 }
      },
      model_version: 'v1.0.0',
      timestamp: '2025-01-09T22:04:00Z'
    }
  },
  
  ML_PREDICTION_REQUEST: {
    type: 'ml_prediction_request',
    from: 'code-owner-id',
    to: 'ml-engine',
    payload: {
      context: 'function processData() { // TODO: implement }',
      file_type: 'javascript',
      patterns: ['TODO'],
      request_id: 'pred-123'
    }
  },
  
  ML_PREDICTION_RESPONSE: {
    type: 'ml_prediction_response',
    from: 'ml-engine',
    to: 'code-owner-id',
    payload: {
      request_id: 'pred-123',
      success_probability: 0.87,
      recommended_approach: 'pattern_replacement',
      confidence: 0.92,
      alternative_approaches: [
        { approach: 'context_analysis', confidence: 0.75 },
        { approach: 'similar_code_search', confidence: 0.68 }
      ]
    }
  },
  
  // Error and Status Messages
  ERROR_NOTIFICATION: {
    type: 'error',
    from: 'any-service',
    to: 'hallucination-eliminator',
    payload: {
      error_type: 'assignment_failed',
      message: 'No available code owners for assignment',
      severity: 'high',
      context: {
        file: 'path/to/file.js',
        line: 42,
        retry_count: 3
      },
      timestamp: '2025-01-09T22:04:00Z'
    }
  },
  
  STATUS_UPDATE: {
    type: 'status_update',
    from: 'any-service',
    to: 'hallucination-eliminator',
    payload: {
      service: 'ai-coder-1',
      status: 'busy',
      current_tasks: 2,
      max_tasks: 3,
      performance: {
        success_rate: 0.92,
        avg_completion_time: 180
      },
      timestamp: '2025-01-09T22:04:00Z'
    }
  },
  
  // Heartbeat Messages
  PING: {
    type: 'ping',
    from: 'any-service',
    to: 'r2-coordinator',
    payload: {
      timestamp: '2025-01-09T22:04:00Z',
      service: 'ai-coder-1'
    }
  },
  
  PONG: {
    type: 'pong',
    from: 'r2-coordinator',
    to: 'any-service',
    payload: {
      timestamp: '2025-01-09T22:04:00Z',
      response_time: 15
    }
  },
  
  // Discord Alert Messages
  DISCORD_ALERT: {
    type: 'discord_alert',
    from: 'hallucination-eliminator',
    to: 'discord-webhook',
    payload: {
      alert_type: 'hallucination_elimination_failure',
      title: 'Code Owner Failed After 5 Attempts',
      color: 0xff0000,
      fields: [
        { name: 'Code Owner', value: 'ai-coder-1' },
        { name: 'Clone', value: 'ai-coder-1-clone' },
        { name: 'File', value: 'src/example.js:42' },
        { name: 'Issue', value: 'placeholder' },
        { name: 'Retry Count', value: '5/5' },
        { name: 'R2 Context', value: 'r2://ai-hallucination/contexts/...' },
        { name: 'Timestamp', value: '2025-01-09T22:04:00Z' }
      ]
    }
  }
};

// Message validation schemas
const MESSAGE_SCHEMAS = {
  hallucination_detection: {
    required: ['file', 'line', 'issue', 'severity'],
    optional: ['context', 'retry_count', 'max_retries', 'deadline', 'codeOwner', 'clone']
  },
  code_owner_response: {
    required: ['file', 'line', 'status'],
    optional: ['estimated_completion', 'context_loaded', 'tokens_received', 'progress', 'current_approach']
  },
  completion_notification: {
    required: ['file', 'line', 'status', 'quality_score'],
    optional: ['context_saved', 'learning_data', 'code_changes']
  },
  clone_activation: {
    required: ['original_owner', 'file', 'line', 'issue'],
    optional: ['clone_id', 'priority', 'deadline', 'context']
  }
};

// Message factory functions
class MessageFactory {
  static createHallucinationDetection(file, line, issue, options = {}) {
    return {
      type: 'hallucination_detection',
      from: 'hallucination-eliminator',
      to: options.codeOwner || 'code-owner-id',
      payload: {
        file,
        line,
        issue,
        severity: options.severity || 'medium',
        context: options.context || null,
        retry_count: options.retry_count || 1,
        max_retries: options.max_retries || 5,
        deadline: options.deadline || new Date(Date.now() + 5 * 60 * 1000).toISOString(),
        codeOwner: options.codeOwner || null,
        clone: options.clone || null
      }
    };
  }
  
  static createCodeOwnerResponse(file, line, status, options = {}) {
    return {
      type: 'code_owner_response',
      from: options.from || 'code-owner-id',
      to: 'hallucination-eliminator',
      payload: {
        file,
        line,
        status,
        estimated_completion: options.estimated_completion || null,
        context_loaded: options.context_loaded || false,
        tokens_received: options.tokens_received || false,
        progress: options.progress || 0,
        current_approach: options.current_approach || 'unknown'
      }
    };
  }
  
  static createCompletionNotification(file, line, status, qualityScore, options = {}) {
    return {
      type: 'completion_notification',
      from: options.from || 'code-owner-id',
      to: 'hallucination-eliminator',
      payload: {
        file,
        line,
        status,
        quality_score: qualityScore,
        context_saved: options.context_saved || null,
        learning_data: options.learning_data || {},
        code_changes: options.code_changes || {}
      }
    };
  }
  
  static createCloneActivation(originalOwner, file, line, issue, options = {}) {
    return {
      type: 'clone_activation',
      from: 'hallucination-eliminator',
      to: 'clone-manager',
      payload: {
        original_owner: originalOwner,
        clone_id: options.clone_id || `${originalOwner}-clone`,
        file,
        line,
        issue,
        priority: options.priority || 'medium',
        deadline: options.deadline || new Date(Date.now() + 5 * 60 * 1000).toISOString(),
        context: options.context || null
      }
    };
  }
  
  static createDiscordAlert(alertType, title, fields, options = {}) {
    return {
      type: 'discord_alert',
      from: 'hallucination-eliminator',
      to: 'discord-webhook',
      payload: {
        alert_type: alertType,
        title,
        color: options.color || 0xff0000,
        fields,
        timestamp: new Date().toISOString()
      }
    };
  }
}

// Message validation
class MessageValidator {
  static validate(message) {
    const schema = MESSAGE_SCHEMAS[message.type];
    if (!schema) {
      return { valid: false, error: `Unknown message type: ${message.type}` };
    }
    
    const payload = message.payload || {};
    const missing = schema.required.filter(field => !(field in payload));
    
    if (missing.length > 0) {
      return { valid: false, error: `Missing required fields: ${missing.join(', ')}` };
    }
    
    return { valid: true };
  }
  
  static validateAndFix(message) {
    const validation = this.validate(message);
    if (validation.valid) {
      return message;
    }
    
    // Try to fix common issues
    const fixed = { ...message };
    const schema = MESSAGE_SCHEMAS[message.type];
    
    if (schema) {
      const payload = fixed.payload || {};
      
      // Add missing required fields with defaults
      schema.required.forEach(field => {
        if (!(field in payload)) {
          payload[field] = this.getDefaultValue(field);
        }
      });
      
      fixed.payload = payload;
    }
    
    return fixed;
  }
  
  static getDefaultValue(field) {
    const defaults = {
      'file': 'unknown',
      'line': 0,
      'issue': 'unknown',
      'severity': 'medium',
      'status': 'pending',
      'quality_score': 0.0,
      'retry_count': 0,
      'max_retries': 5
    };
    return defaults[field] || null;
  }
}

// Export everything
module.exports = {
  MESSAGE_TYPES,
  MESSAGE_SCHEMAS,
  MessageFactory,
  MessageValidator
};

// CLI usage for testing
if (require.main === module) {
  console.log('UTM Message Types and Validation');
  console.log('================================');
  
  // Test message creation
  const detection = MessageFactory.createHallucinationDetection(
    'src/example.js', 
    42, 
    'placeholder',
    { severity: 'high', codeOwner: 'ai-coder-1' }
  );
  
  console.log('Created hallucination detection:');
  console.log(JSON.stringify(detection, null, 2));
  
  // Test validation
  const validation = MessageValidator.validate(detection);
  console.log('\nValidation result:', validation);
  
  // Test invalid message
  const invalid = { type: 'hallucination_detection', payload: {} };
  const invalidValidation = MessageValidator.validate(invalid);
  console.log('\nInvalid message validation:', invalidValidation);
  
  // Test fixing
  const fixed = MessageValidator.validateAndFix(invalid);
  console.log('\nFixed message:');
  console.log(JSON.stringify(fixed, null, 2));
}
