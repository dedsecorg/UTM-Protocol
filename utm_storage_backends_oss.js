/**
 * UTM Protocol - Open Source Storage Backends
 * JavaScript wrapper for Python UTM storage backends
 * 
 * This module provides a JavaScript interface to the Python UTM storage backends
 * for the open source version of the UTM Protocol.
 */

const { spawn } = require('child_process');
const path = require('path');

class UTMStorageManager {
    constructor() {
        this.pythonScript = path.join(__dirname, 'utm_storage_backends_oss_final.py');
        this.isInitialized = false;
    }

    /**
     * Initialize the UTM storage system
     */
    async initialize() {
        if (this.isInitialized) {
            return { success: true, message: 'Already initialized' };
        }

        try {
            const result = await this._callPythonMethod('initialize');
            if (result.success) {
                this.isInitialized = true;
            }
            return result;
        } catch (error) {
            return { success: false, error: error.message };
        }
    }

    /**
     * Store data in UTM format
     */
    async storeData(data, options = {}) {
        try {
            return await this._callPythonMethod('store_data', { data, options });
        } catch (error) {
            return { success: false, error: error.message };
        }
    }

    /**
     * Retrieve data from UTM storage
     */
    async retrieveData(query, options = {}) {
        try {
            return await this._callPythonMethod('retrieve_data', { query, options });
        } catch (error) {
            return { success: false, error: error.message };
        }
    }

    /**
     * Update existing data
     */
    async updateData(id, data, options = {}) {
        try {
            return await this._callPythonMethod('update_data', { id, data, options });
        } catch (error) {
            return { success: false, error: error.message };
        }
    }

    /**
     * Delete data from storage
     */
    async deleteData(id, options = {}) {
        try {
            return await this._callPythonMethod('delete_data', { id, options });
        } catch (error) {
            return { success: false, error: error.message };
        }
    }

    /**
     * Get storage statistics
     */
    async getStats() {
        try {
            return await this._callPythonMethod('get_stats');
        } catch (error) {
            return { success: false, error: error.message };
        }
    }

    /**
     * Health check for storage system
     */
    async healthCheck() {
        try {
            return await this._callPythonMethod('health_check');
        } catch (error) {
            return { success: false, error: error.message };
        }
    }

    /**
     * Call Python method via subprocess
     */
    _callPythonMethod(method, params = {}) {
        return new Promise((resolve, reject) => {
            const python = spawn('python3', [this.pythonScript, method, JSON.stringify(params)]);
            
            let stdout = '';
            let stderr = '';

            python.stdout.on('data', (data) => {
                stdout += data.toString();
            });

            python.stderr.on('data', (data) => {
                stderr += data.toString();
            });

            python.on('close', (code) => {
                if (code === 0) {
                    try {
                        const result = JSON.parse(stdout);
                        resolve(result);
                    } catch (error) {
                        reject(new Error(`Failed to parse Python output: ${error.message}`));
                    }
                } else {
                    reject(new Error(`Python script failed with code ${code}: ${stderr}`));
                }
            });

            python.on('error', (error) => {
                reject(new Error(`Failed to start Python script: ${error.message}`));
            });
        });
    }
}

// Export the class
module.exports = {
    UTMStorageManager
};

// Also export a default instance for convenience
module.exports.default = new UTMStorageManager();
