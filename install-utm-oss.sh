#!/bin/bash

# UTM Protocol Open Source Installer
# Installs all dependencies and sets up the UTM Protocol with open source features only

set -euo pipefail

# Colors for output
RED='\033[0;31m'
GREEN='\033[0;32m'
YELLOW='\033[1;33m'
BLUE='\033[0;34m'
PURPLE='\033[0;35m'
CYAN='\033[0;36m'
WHITE='\033[1;37m'
NC='\033[0m' # No Color

# Configuration
PROJECT_ROOT="/srv/overide-x-server"
SCRIPT_DIR="$(cd "$(dirname "$(readlink -f "${BASH_SOURCE[0]}")")" && pwd)"

# Logging functions
log_info() {
    echo -e "${BLUE}[$(date '+%Y-%m-%d %H:%M:%S')] INFO: $1${NC}"
}

log_success() {
    echo -e "${GREEN}[$(date '+%Y-%m-%d %H:%M:%S')] SUCCESS: $1${NC}"
}

log_warn() {
    echo -e "${YELLOW}[$(date '+%Y-%m-%d %H:%M:%S')] WARNING: $1${NC}"
}

log_error() {
    echo -e "${RED}[$(date '+%Y-%m-%d %H:%M:%S')] ERROR: $1${NC}"
}

# Check if running as root
check_root() {
    if [[ $EUID -ne 0 ]]; then
        log_error "This script must be run as root"
        exit 1
    fi
}

# Install Node.js dependencies (OSS only)
install_node_dependencies() {
    log_info "Installing Node.js dependencies for UTM Protocol (OSS version)..."
    
    cd "${PROJECT_ROOT}"
    
    # Core OSS dependencies only
    npm install express-validator
    npm install jsonwebtoken
    npm install express-rate-limit
    npm install helmet
    npm install cors
    npm install morgan
    npm install compression
    npm install express-session
    npm install sqlite3
    npm install better-sqlite3
    npm install ws
    npm install socket.io
    npm install multer
    npm install bcryptjs
    npm install crypto-js
    npm install node-cron
    npm install winston
    npm install dotenv
    npm install joi
    npm install express-joi-validation
    npm install express-async-errors
    npm install http-errors
    npm install express-ws
    npm install uuid
    npm install moment
    npm install lodash
    npm install axios
    npm install node-fetch
    npm install form-data
    npm install qs
    npm install url
    npm install path
    npm install fs-extra
    npm install glob
    npm install chokidar
    npm install nodemon
    
    log_success "Node.js OSS dependencies installed successfully"
}

# Install Python dependencies (OSS only)
install_python_dependencies() {
    log_info "Installing Python dependencies for UTM Protocol (OSS version)..."
    
    # Install OSS Python packages only
    pip3 install --upgrade pip
    pip3 install requests
    pip3 install aiohttp
    pip3 install asyncio
    pip3 install sqlite3
    pip3 install json
    pip3 install datetime
    pip3 install uuid
    pip3 install hashlib
    pip3 install hmac
    pip3 install base64
    pip3 install cryptography
    pip3 install pyjwt
    pip3 install python-dotenv
    pip3 install aiofiles
    pip3 install aiohttp-cors
    pip3 install aiohttp-session
    pip3 install aiohttp-security
    pip3 install aiohttp-jinja2
    pip3 install jinja2
    pip3 install markupsafe
    pip3 install itsdangerous
    pip3 install werkzeug
    pip3 install click
    pip3 install flask
    pip3 install fastapi
    pip3 install uvicorn
    pip3 install pydantic
    pip3 install sqlalchemy
    pip3 install alembic
    pip3 install psycopg2-binary
    pip3 install redis
    pip3 install celery
    pip3 install flower
    pip3 install gunicorn
    pip3 install supervisor
    pip3 install systemd-python
    pip3 install python-systemd
    pip3 install watchdog
    pip3 install schedule
    pip3 install croniter
    pip3 install pytz
    pip3 install tzlocal
    pip3 install python-dateutil
    pip3 install arrow
    pip3 install pendulum
    pip3 install freezegun
    pip3 install pytest
    pip3 install pytest-asyncio
    pip3 install pytest-cov
    pip3 install pytest-mock
    pip3 install black
    pip3 install flake8
    pip3 install mypy
    pip3 install isort
    pip3 install pre-commit
    pip3 install bandit
    pip3 install safety
    pip3 install pipenv
    pip3 install poetry
    pip3 install setuptools
    pip3 install wheel
    pip3 install twine
    
    log_success "Python OSS dependencies installed successfully"
}

# Create necessary directories
create_directories() {
    log_info "Creating necessary directories..."
    
    # UTM specific directories
    mkdir -p "${PROJECT_ROOT}/logs/utm"
    mkdir -p "${PROJECT_ROOT}/data/utm"
    mkdir -p "${PROJECT_ROOT}/config/utm"
    mkdir -p "${PROJECT_ROOT}/backups/utm"
    mkdir -p "${PROJECT_ROOT}/cache/utm"
    mkdir -p "${PROJECT_ROOT}/temp/utm"
    
    # SSL/TLS directories
    mkdir -p "${PROJECT_ROOT}/config/ssl-termination"
    mkdir -p "${PROJECT_ROOT}/certs"
    
    # DPCP directories
    mkdir -p "${PROJECT_ROOT}/data/dpcp"
    mkdir -p "${PROJECT_ROOT}/config/dpcp"
    mkdir -p "${PROJECT_ROOT}/logs/dpcp"
    
    # Service registry directories
    mkdir -p "${PROJECT_ROOT}/data/backups"
    mkdir -p "${PROJECT_ROOT}/data/service-registry"
    
    # Firewall directories
    mkdir -p "${PROJECT_ROOT}/firewall/rules"
    mkdir -p "${PROJECT_ROOT}/firewall/profiles"
    mkdir -p "${PROJECT_ROOT}/firewall/groups"
    
    # AI directories
    mkdir -p "${PROJECT_ROOT}/config/ai"
    mkdir -p "${PROJECT_ROOT}/logs/ai"
    mkdir -p "${PROJECT_ROOT}/data/ai"
    
    log_success "Directories created successfully"
}

# Set up environment variables (OSS version)
setup_environment() {
    log_info "Setting up environment variables (OSS version)..."
    
    local env_file="${PROJECT_ROOT}/.env"
    
    # Check if .env file exists
    if [[ ! -f "${env_file}" ]]; then
        log_warn ".env file not found, creating OSS template..."
        cat > "${env_file}" << 'EOF'
# UTM Protocol Environment Variables (OSS Version)
NODE_ENV=production
UTM_ENABLED=true
UTM_USE_PROPRIETARY=false
UTM_ML_ENABLED=false

# JWT Configuration
JWT_SECRET=your_jwt_secret_here
JWT_ENCRYPTION_KEY=your_jwt_encryption_key_here

# Database Configuration (OSS - Local only)
UTM_SQLITE_PATH=/srv/overide-x-server/data/utm.db
UTM_FILE_PATH=/srv/overide-x-server/data/utm-tokens.json

# Domain Configuration
DOMAIN_NAME_ENTERPRISE=your_enterprise_domain.com
DOMAIN_NAME_PRODUCT_SHOP=your_shop_domain.com
DOMAIN_NAME_PRODUCT_APP=your_app_domain.com

# SSL/TLS Configuration
SSL_MODE=full_strict
TLS_VERSION_MIN=1.2
TLS_VERSION_MAX=1.3

# DPCP Configuration
DPCP_ENABLED=true
DPCP_LEASE_DURATION=3600
DPCP_AUTO_RENEW=true

# Port Configuration
UTM_WEB_PORT=dynamic
UTM_API_PORT=dynamic
UTM_WEBSOCKET_PORT=dynamic

# Note: Cloudflare and Discord integration disabled in OSS version
# CLOUDFLARE_API_KEY=disabled_in_oss
# DISCORD_ALERTS_AND_ERRORS_SENTINEL=disabled_in_oss
EOF
        log_warn "Please edit ${env_file} with your actual configuration values"
    else
        log_info ".env file already exists, skipping creation"
    fi
    
    log_success "Environment variables setup completed (OSS version)"
}

# Set up SSL/TLS configuration (OSS version)
setup_ssl_config() {
    log_info "Setting up SSL/TLS configuration (OSS version)..."
    
    local ssl_config_file="${PROJECT_ROOT}/config/ssl-termination/ssl.conf"
    
    cat > "${ssl_config_file}" << 'EOF'
# SSL/TLS Configuration (OSS Version)
# Basic SSL/TLS configuration without Cloudflare integration

# SSL Mode Settings
SSL_MODE="full_strict"
SSL_EDGE_CERTIFICATES="self_signed"
SSL_ORIGIN_CERTIFICATES="enabled"

# TLS Configuration
TLS_VERSION_MIN="1.2"
TLS_VERSION_MAX="1.3"
TLS_CIPHER_SUITES="ECDHE-RSA-AES256-GCM-SHA384:ECDHE-RSA-AES128-GCM-SHA256"
TLS_ECDH_CURVE="prime256v1"

# Certificate Management
CERTIFICATE_AUTHORITY="self_signed"
CERTIFICATE_VALIDATION="basic"
CERTIFICATE_TRANSPARENCY="disabled"
CERTIFICATE_MONITORING="basic"

# Security Features
HSTS_ENABLED="true"
HSTS_MAX_AGE="31536000"
HSTS_INCLUDE_SUBDOMAINS="true"
HSTS_PRELOAD="false"
TLS_1_3_ENABLED="true"
OPPORTUNISTIC_ENCRYPTION="disabled"

# Performance Optimizations
SSL_SESSION_CACHE="enabled"
SSL_SESSION_TICKETS="enabled"
SSL_SESSION_TIMEOUT="300"
TLS_FALSE_START="enabled"

# Monitoring and Logging
SSL_ANALYTICS="basic"
SSL_LOGGING="enabled"
SSL_ALERTS="disabled"
EOF
    
    log_success "SSL/TLS configuration created (OSS version)"
}

# Set up DPCP configuration (OSS version)
setup_dpcp_config() {
    log_info "Setting up DPCP configuration (OSS version)..."
    
    local dpcp_config_file="${PROJECT_ROOT}/config/dpcp-config.json"
    
    cat > "${dpcp_config_file}" << 'EOF'
{
  "dpcp": {
    "enabled": true,
    "lease_duration": 3600,
    "auto_renew": true,
    "ranges": {
      "localhost-dev": {
        "start": 49152,
        "end": 49999,
        "description": "Development services on localhost"
      },
      "lan-web": {
        "start": 50000,
        "end": 50999,
        "description": "Web services on LAN"
      },
      "lan-admin": {
        "start": 51000,
        "end": 51999,
        "description": "Admin services on LAN"
      },
      "wan-api": {
        "start": 52000,
        "end": 52999,
        "description": "API services on WAN"
      },
      "man-database": {
        "start": 53000,
        "end": 53999,
        "description": "Database services on MAN"
      }
    }
  },
  "port_merger": {
    "enabled": true,
    "merge_groups": [
      {
        "name": "api-gateway",
        "external_port": 443,
        "protocol": "https",
        "description": "Main API gateway"
      },
      {
        "name": "admin-gateway",
        "external_port": 8181,
        "protocol": "https",
        "description": "Admin interface gateway"
      },
      {
        "name": "web-gateway",
        "external_port": 80,
        "protocol": "http",
        "description": "Web interface gateway"
      }
    ],
    "routing_methods": [
      "hostname",
      "path",
      "sni",
      "header"
    ],
    "network_layers": [
      "localhost",
      "lan",
      "man",
      "wan"
    ]
  }
}
EOF
    
    log_success "DPCP configuration created (OSS version)"
}

# Set up service registry (OSS version)
setup_service_registry() {
    log_info "Setting up service registry (OSS version)..."
    
    local service_registry_file="${PROJECT_ROOT}/data/service-registry.json"
    
    cat > "${service_registry_file}" << 'EOF'
{
  "services": {},
  "last_updated": null,
  "version": "1.0.0",
  "discovery": {
    "enabled": true,
    "auto_register": true,
    "health_check_interval": 30,
    "service_timeout": 60
  },
  "networking": {
    "internal_base_url": "http://localhost",
    "external_base_url": "https://${DOMAIN_NAME_ENTERPRISE}",
    "enterprise_domain": "${DOMAIN_NAME_ENTERPRISE}",
    "product_shop_domain": "${DOMAIN_NAME_PRODUCT_SHOP}",
    "product_app_domain": "${DOMAIN_NAME_PRODUCT_APP}",
    "default_health_path": "/health",
    "default_api_path": "/api"
  },
  "discord": {
    "alerts_webhook": "disabled_in_oss",
    "alerts_channel": "disabled_in_oss"
  }
}
EOF
    
    log_success "Service registry created (OSS version)"
}

# Set up DPCP leases file
setup_dpcp_leases() {
    log_info "Setting up DPCP leases file..."
    
    local dpcp_leases_file="${PROJECT_ROOT}/data/dpcp-leases.json"
    
    cat > "${dpcp_leases_file}" << 'EOF'
{
  "leases": [],
  "last_updated": null,
  "version": "1.0.0"
}
EOF
    
    log_success "DPCP leases file created"
}

# Set up systemd service files (OSS version)
setup_systemd_services() {
    log_info "Setting up systemd service files (OSS version)..."
    
    # UTM Server service (OSS version)
    cat > "/etc/systemd/system/utm-server-oss.service" << 'EOF'
[Unit]
Description=UTM Protocol Server - Universal Token Management (OSS Version)
After=network.target
Wants=network.target

[Service]
Type=simple
User=root
Group=root
WorkingDirectory=/srv/overide-x-server
ExecStart=/usr/bin/node /srv/overide-x-server/server.js
Restart=always
RestartSec=10
Environment=NODE_ENV=production
Environment=UTM_ENABLED=true
Environment=UTM_USE_PROPRIETARY=false

# Logging
StandardOutput=journal
StandardError=journal
SyslogIdentifier=utm-server-oss

# Security
NoNewPrivileges=true
PrivateTmp=true
ProtectSystem=strict
ProtectHome=true
ReadWritePaths=/srv/overide-x-server/data
ReadWritePaths=/srv/overide-x-server/logs
ReadWritePaths=/srv/overide-x-server/cache
ReadWritePaths=/srv/overide-x-server/temp

[Install]
WantedBy=multi-user.target
EOF

    # Reload systemd
    systemctl daemon-reload
    
    log_success "Systemd service files created and loaded (OSS version)"
}

# Set up cron jobs (OSS version)
setup_cron_jobs() {
    log_info "Setting up cron jobs (OSS version)..."
    
    # Service registry update (every hour)
    (crontab -l 2>/dev/null; echo "0 * * * * /srv/overide-x-server/scripts/service-registry-manager.sh update") | crontab -
    
    # DPCP lease renewal (every 30 minutes)
    (crontab -l 2>/dev/null; echo "*/30 * * * * /srv/overide-x-server/scripts/dpcp-manager.sh renew-all") | crontab -
    
    # Health checks (every 5 minutes)
    (crontab -l 2>/dev/null; echo "*/5 * * * * /srv/overide-x-server/scripts/service-discovery.sh health-check") | crontab -
    
    log_success "Cron jobs set up successfully (OSS version)"
}

# Set up firewall rules (OSS version)
setup_firewall() {
    log_info "Setting up firewall rules (OSS version)..."
    
    # Initialize DPCP firewall integration (without Cloudflare)
    if [[ -f "${PROJECT_ROOT}/firewall/firewall_manager.sh" ]]; then
        "${PROJECT_ROOT}/firewall/firewall_manager.sh" init-dpcp
        log_success "Firewall rules initialized (OSS version)"
    else
        log_warn "Firewall manager not found, skipping firewall setup"
    fi
}

# Main installation function
main() {
    echo -e "${PURPLE}"
    echo "=========================================="
    echo "  UTM Protocol Open Source Installer"
    echo "=========================================="
    echo -e "${NC}"
    
    log_info "Starting UTM Protocol open source installation..."
    
    # Check prerequisites
    check_root
    
    # Install dependencies
    install_node_dependencies
    install_python_dependencies
    
    # Set up directories and configuration
    create_directories
    setup_environment
    setup_ssl_config
    setup_dpcp_config
    setup_service_registry
    setup_dpcp_leases
    
    # Set up system services
    setup_systemd_services
    setup_cron_jobs
    setup_firewall
    
    echo -e "${GREEN}"
    echo "=========================================="
    echo "  OSS Installation Completed Successfully!"
    echo "=========================================="
    echo -e "${NC}"
    
    log_success "UTM Protocol open source installation completed!"
    log_info "Next steps:"
    log_info "1. Edit ${PROJECT_ROOT}/.env with your actual configuration values"
    log_info "2. Configure domains (Cloudflare integration disabled in OSS)"
    log_info "3. Register services with ovx-sm: ovx-sm register-all"
    log_info "4. Start services: systemctl start utm-server-oss"
    log_info "5. Initialize DPCP: ovx-sm dpcp-init"
    
    echo -e "${YELLOW}"
    echo "Note: This is the OSS version without proprietary features:"
    echo "- No Cloudflare integration"
    echo "- No Discord webhook alerts"
    echo "- No ML optimization"
    echo "- Local storage only"
    echo -e "${NC}"
}

# Run main function
main "$@"
