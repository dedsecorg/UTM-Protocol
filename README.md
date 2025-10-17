# UTM Protocol - Open Source Version

**UTM Protocol** stands for **Universal Token Management** Protocol.

This repository contains the open source implementation of the UTM Protocol, a dynamic port management and service orchestration system.

## Features

- **Local Storage**: File-based storage backend for development and testing
- **Service Discovery**: Basic service registration and discovery
- **Health Monitoring**: Built-in health checks and monitoring
- **Cross-Platform**: Works on Linux, macOS, and Windows

## Installation

### Quick Install

```bash
# Make the installer executable
chmod +x install-utm-oss.sh

# Run the installer
./install-utm-oss.sh
```

### Manual Installation

1. **Install Dependencies**:
   ```bash
   # Node.js dependencies
   npm install express cors helmet morgan winston
   
   # Python dependencies
   pip3 install flask requests python-dotenv
   ```

2. **Configure Environment**:
   ```bash
   cp .env.example .env
   # Edit .env with your configuration
   ```

3. **Initialize Storage**:
   ```bash
   python3 utm_storage_backends_oss_final.py initialize
   ```

## Usage

### JavaScript/Node.js

```javascript
const { UTMStorageManager } = require('./utm_storage_backends_oss.js');

const storage = new UTMStorageManager();

// Initialize
await storage.initialize();

// Store data
const result = await storage.storeData({
    type: 'test',
    data: { message: 'Hello UTM!' }
});

// Retrieve data
const data = await storage.retrieveData({ type: 'test' });
```

### Python

```python
from utm_storage_backends_oss_final import UTMStorageManager

storage = UTMStorageManager()

# Initialize
storage.initialize()

# Store data
result = storage.store_data({
    'type': 'test',
    'data': {'message': 'Hello UTM!'}
})

# Retrieve data
data = storage.retrieve_data({'type': 'test'})
```

## Configuration

The system uses environment variables for configuration:

- `UTM_STORAGE_PATH`: Path to storage directory (default: `./data`)
- `UTM_LOG_LEVEL`: Logging level (default: `info`)
- `UTM_PORT`: API port (default: `3000`)

## API Endpoints

- `GET /health` - Health check
- `POST /api/store` - Store data
- `GET /api/retrieve` - Retrieve data
- `PUT /api/update/:id` - Update data
- `DELETE /api/delete/:id` - Delete data
- `GET /api/stats` - Get statistics

## Development

### Running Tests

```bash
# Run Python tests
python3 -m pytest tests/

# Run Node.js tests
npm test
```

### Building

```bash
# Build for production
npm run build
```

## License

This project is dual-licensed under Apache 2.0 for the open-source version. All proprietary extensions, enhancements, and non-public builds remain the sole property of Glenn Mesel and are not covered under this license.

## Contributing

1. Fork the repository
2. Create a feature branch
3. Make your changes
4. Add tests
5. Submit a pull request

## Support

For issues and questions:
- Create an issue in this repository
- Check the documentation in `/docs`
- Review the examples in `/examples`
