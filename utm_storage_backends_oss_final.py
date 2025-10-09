#!/usr/bin/env python3
"""
UTM Protocol Storage Backends - Open Source Version
Multi-storage backend system for UTM Protocol with open-source compatible backends.
"""

import time
import json
import os
import pickle
import logging
from typing import Dict, List, Any, Optional, Union
from abc import ABC, abstractmethod
from dataclasses import dataclass, asdict
import hashlib
import base64
import asyncio
import threading
import queue
import sqlite3
from pathlib import Path

# Quantum-safe cryptography imports (optional)
try:
    import oqs
    QUANTUM_SAFE_AVAILABLE = True
except ImportError:
    QUANTUM_SAFE_AVAILABLE = False

# WebSocket imports (optional)
try:
    import websockets
    from websockets.sync.client import connect as sync_connect
    WEBSOCKET_AVAILABLE = True
except ImportError:
    WEBSOCKET_AVAILABLE = False

# SSH imports (optional)
try:
    import asyncssh
    SSH_AVAILABLE = True
except ImportError:
    SSH_AVAILABLE = False

# Set up logging
logging.basicConfig(level=logging.INFO)
logger = logging.getLogger(__name__)

@dataclass
class UTMStorageConfig:
    """Configuration for UTM storage backends"""
    backend_type: str = "oss"  # "oss" for open source
    primary_backend: str = "local"
    fallback_backends: List[str] = None
    local_config: Dict[str, Any] = None
    file_config: Dict[str, Any] = None
    websocket_config: Dict[str, Any] = None
    ssh_config: Dict[str, Any] = None
    quantum_safe_config: Dict[str, Any] = None
    
    def __post_init__(self):
        if self.fallback_backends is None:
            self.fallback_backends = ["file"]
        if self.local_config is None:
            self.local_config = {"db_path": "./utm_tokens.db"}
        if self.file_config is None:
            self.file_config = {"storage_dir": "./utm_tokens"}
        if self.websocket_config is None:
            self.websocket_config = {"enabled": False}
        if self.ssh_config is None:
            self.ssh_config = {"enabled": False}
        if self.quantum_safe_config is None:
            self.quantum_safe_config = {"enabled": QUANTUM_SAFE_AVAILABLE}

@dataclass
class QuantumSafeConfig:
    """Configuration for quantum-safe cryptography"""
    enabled: bool = False
    kem_algorithm: str = "ML-KEM-768"
    dsa_algorithm: str = "ML-DSA-65"
    symmetric_algorithm: str = "AES-256-GCM"
    key_size: int = 32

class QuantumSafeCrypto:
    """Quantum-safe cryptography implementation"""
    
    def __init__(self, config: QuantumSafeConfig):
        self.config = config
        self.enabled = config.enabled and QUANTUM_SAFE_AVAILABLE
        
        if self.enabled:
            try:
                self.kem = oqs.KeyEncapsulation(config.kem_algorithm)
                self.dsa = oqs.Signature(config.dsa_algorithm)
                logger.info(f"Quantum-safe crypto initialized: {config.kem_algorithm}, {config.dsa_algorithm}")
            except Exception as e:
                logger.warning(f"Failed to initialize quantum-safe crypto: {e}")
                self.enabled = False
        else:
            logger.info("Quantum-safe crypto disabled")
    
    def generate_keypair(self) -> tuple:
        """Generate quantum-safe key pair"""
        if not self.enabled:
            return None, None
        
        try:
            public_key = self.kem.generate_keypair()
            private_key = self.kem.export_secret_key()
            return public_key, private_key
        except Exception as e:
            logger.error(f"Failed to generate quantum-safe keypair: {e}")
            return None, None
    
    def encrypt(self, data: bytes, public_key: bytes) -> tuple:
        """Encrypt data with quantum-safe encryption"""
        if not self.enabled:
            return data, None
        
        try:
            ciphertext, shared_secret = self.kem.encap_secret(public_key)
            # Use shared secret for symmetric encryption
            encrypted_data = self._symmetric_encrypt(data, shared_secret)
            return encrypted_data, ciphertext
        except Exception as e:
            logger.error(f"Failed to encrypt with quantum-safe crypto: {e}")
            return data, None
    
    def decrypt(self, encrypted_data: bytes, ciphertext: bytes, private_key: bytes) -> bytes:
        """Decrypt data with quantum-safe decryption"""
        if not self.enabled:
            return encrypted_data
        
        try:
            shared_secret = self.kem.decap_secret(ciphertext, private_key)
            decrypted_data = self._symmetric_decrypt(encrypted_data, shared_secret)
            return decrypted_data
        except Exception as e:
            logger.error(f"Failed to decrypt with quantum-safe crypto: {e}")
            return encrypted_data
    
    def sign(self, data: bytes, private_key: bytes) -> bytes:
        """Sign data with quantum-safe signature"""
        if not self.enabled:
            return b""
        
        try:
            signature = self.dsa.sign(data, private_key)
            return signature
        except Exception as e:
            logger.error(f"Failed to sign with quantum-safe crypto: {e}")
            return b""
    
    def verify(self, data: bytes, signature: bytes, public_key: bytes) -> bool:
        """Verify quantum-safe signature"""
        if not self.enabled:
            return True
        
        try:
            is_valid = self.dsa.verify(data, signature, public_key)
            return is_valid
        except Exception as e:
            logger.error(f"Failed to verify quantum-safe signature: {e}")
            return False
    
    def _symmetric_encrypt(self, data: bytes, key: bytes) -> bytes:
        """Symmetric encryption using AES-256-GCM"""
        try:
            from cryptography.hazmat.primitives.ciphers.aead import AESGCM
            from cryptography.hazmat.primitives import hashes
            from cryptography.hazmat.primitives.kdf.pbkdf2 import PBKDF2HMAC
            
            # Derive key from shared secret
            kdf = PBKDF2HMAC(
                algorithm=hashes.SHA256(),
                length=32,
                salt=b'utm_salt',
                iterations=100000,
            )
            derived_key = kdf.derive(key)
            
            # Encrypt with AES-GCM
            aesgcm = AESGCM(derived_key)
            nonce = os.urandom(12)
            ciphertext = aesgcm.encrypt(nonce, data, None)
            
            return nonce + ciphertext
        except Exception as e:
            logger.error(f"Failed to perform symmetric encryption: {e}")
            return data
    
    def _symmetric_decrypt(self, encrypted_data: bytes, key: bytes) -> bytes:
        """Symmetric decryption using AES-256-GCM"""
        try:
            from cryptography.hazmat.primitives.ciphers.aead import AESGCM
            from cryptography.hazmat.primitives import hashes
            from cryptography.hazmat.primitives.kdf.pbkdf2 import PBKDF2HMAC
            
            # Derive key from shared secret
            kdf = PBKDF2HMAC(
                algorithm=hashes.SHA256(),
                length=32,
                salt=b'utm_salt',
                iterations=100000,
            )
            derived_key = kdf.derive(key)
            
            # Decrypt with AES-GCM
            aesgcm = AESGCM(derived_key)
            nonce = encrypted_data[:12]
            ciphertext = encrypted_data[12:]
            plaintext = aesgcm.decrypt(nonce, ciphertext, None)
            
            return plaintext
        except Exception as e:
            logger.error(f"Failed to perform symmetric decryption: {e}")
            return encrypted_data

@dataclass
class UTMStorageResult:
    """Result of UTM storage operation"""
    success: bool
    data: Any = None
    error: str = None
    backend_used: str = None
    response_time_ms: float = 0.0

class UTMStorageBackend(ABC):
    """Abstract base class for UTM storage backends"""
    
    def __init__(self, config: Dict[str, Any]):
        self.config = config
        self.name = self.__class__.__name__
        self.quantum_safe = None
        
        # Initialize quantum-safe crypto if enabled
        if config.get("quantum_safe_enabled", False):
            quantum_config = QuantumSafeConfig(
                enabled=True,
                kem_algorithm=config.get("kem_algorithm", "ML-KEM-768"),
                dsa_algorithm=config.get("dsa_algorithm", "ML-DSA-65")
            )
            self.quantum_safe = QuantumSafeCrypto(quantum_config)
    
    @abstractmethod
    async def store_utm_token(self, token_id: str, token_data: Dict[str, Any]) -> UTMStorageResult:
        """Store UTM token"""
        pass
    
    @abstractmethod
    async def retrieve_utm_token(self, token_id: str) -> UTMStorageResult:
        """Retrieve UTM token"""
        pass
    
    @abstractmethod
    async def delete_utm_token(self, token_id: str) -> UTMStorageResult:
        """Delete UTM token"""
        pass
    
    @abstractmethod
    async def list_utm_tokens(self, prefix: str = "", limit: int = 100) -> UTMStorageResult:
        """List UTM tokens"""
        pass
    
    @abstractmethod
    async def transfer_utm_token(self, token_id: str, target_ai_id: str, reason: str) -> UTMStorageResult:
        """Transfer UTM token"""
        pass
    
    def _encrypt_data(self, data: Dict[str, Any]) -> Dict[str, Any]:
        """Encrypt data if quantum-safe crypto is enabled"""
        if not self.quantum_safe or not self.quantum_safe.enabled:
            return data
        
        try:
            # Generate keypair for this operation
            public_key, private_key = self.quantum_safe.generate_keypair()
            if not public_key or not private_key:
                return data
            
            # Serialize and encrypt data
            data_bytes = json.dumps(data).encode('utf-8')
            encrypted_data, ciphertext = self.quantum_safe.encrypt(data_bytes, public_key)
            
            # Sign the encrypted data
            signature = self.quantum_safe.sign(encrypted_data, private_key)
            
            return {
                "encrypted_data": base64.b64encode(encrypted_data).decode('utf-8'),
                "ciphertext": base64.b64encode(ciphertext).decode('utf-8'),
                "signature": base64.b64encode(signature).decode('utf-8'),
                "public_key": base64.b64encode(public_key).decode('utf-8'),
                "quantum_safe": True
            }
        except Exception as e:
            logger.error(f"Failed to encrypt data: {e}")
            return data
    
    def _decrypt_data(self, encrypted_data: Dict[str, Any]) -> Dict[str, Any]:
        """Decrypt data if quantum-safe crypto is enabled"""
        if not encrypted_data.get("quantum_safe", False) or not self.quantum_safe:
            return encrypted_data
        
        try:
            # Decode base64 data
            encrypted_bytes = base64.b64decode(encrypted_data["encrypted_data"])
            ciphertext = base64.b64decode(encrypted_data["ciphertext"])
            signature = base64.b64decode(encrypted_data["signature"])
            public_key = base64.b64decode(encrypted_data["public_key"])
            
            # Verify signature
            if not self.quantum_safe.verify(encrypted_bytes, signature, public_key):
                logger.error("Quantum-safe signature verification failed")
                return encrypted_data
            
            # Decrypt data
            decrypted_bytes = self.quantum_safe.decrypt(encrypted_bytes, ciphertext, None)
            decrypted_data = json.loads(decrypted_bytes.decode('utf-8'))
            
            return decrypted_data
        except Exception as e:
            logger.error(f"Failed to decrypt data: {e}")
            return encrypted_data

class LocalStorageBackend(UTMStorageBackend):
    """Local SQLite storage backend"""
    
    def __init__(self, config: Dict[str, Any]):
        super().__init__(config)
        self.db_path = config.get("db_path", "./utm_tokens.db")
        self._init_database()
    
    def _init_database(self):
        """Initialize SQLite database"""
        try:
            os.makedirs(os.path.dirname(self.db_path), exist_ok=True)
            
            with sqlite3.connect(self.db_path) as conn:
                conn.execute("""
                    CREATE TABLE IF NOT EXISTS utm_tokens (
                        token_id TEXT PRIMARY KEY,
                        code_owner_id TEXT NOT NULL,
                        context_data TEXT NOT NULL,
                        metadata TEXT,
                        created_at REAL NOT NULL,
                        expires_at REAL NOT NULL,
                        current_owner TEXT,
                        transfer_count INTEGER DEFAULT 0,
                        last_accessed REAL,
                        quantum_safe BOOLEAN DEFAULT FALSE
                    )
                """)
                
                conn.execute("""
                    CREATE INDEX IF NOT EXISTS idx_code_owner_id ON utm_tokens(code_owner_id)
                """)
                
                conn.execute("""
                    CREATE INDEX IF NOT EXISTS idx_expires_at ON utm_tokens(expires_at)
                """)
                
                conn.execute("""
                    CREATE INDEX IF NOT EXISTS idx_current_owner ON utm_tokens(current_owner)
                """)
                
                conn.commit()
                
            logger.info(f"Local SQLite database initialized: {self.db_path}")
        except Exception as e:
            logger.error(f"Failed to initialize local database: {e}")
            raise
    
    async def store_utm_token(self, token_id: str, token_data: Dict[str, Any]) -> UTMStorageResult:
        """Store UTM token in local SQLite database"""
        start_time = time.time()
        
        try:
            # Encrypt data if quantum-safe crypto is enabled
            encrypted_data = self._encrypt_data(token_data)
            
            with sqlite3.connect(self.db_path) as conn:
                conn.execute("""
                    INSERT OR REPLACE INTO utm_tokens 
                    (token_id, code_owner_id, context_data, metadata, created_at, expires_at, 
                     current_owner, transfer_count, last_accessed, quantum_safe)
                    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """, (
                    token_id,
                    token_data.get("code_owner_id", ""),
                    json.dumps(encrypted_data),
                    json.dumps(token_data.get("metadata", {})),
                    token_data.get("created_at", time.time()),
                    token_data.get("expires_at", time.time() + 86400),
                    token_data.get("current_owner", token_data.get("code_owner_id", "")),
                    token_data.get("transfer_count", 0),
                    time.time(),
                    encrypted_data.get("quantum_safe", False)
                ))
                conn.commit()
            
            response_time = (time.time() - start_time) * 1000
            return UTMStorageResult(
                success=True,
                data={"token_id": token_id, "stored": True},
                backend_used=self.name,
                response_time_ms=response_time
            )
        except Exception as e:
            response_time = (time.time() - start_time) * 1000
            return UTMStorageResult(
                success=False,
                error=str(e),
                backend_used=self.name,
                response_time_ms=response_time
            )
    
    async def retrieve_utm_token(self, token_id: str) -> UTMStorageResult:
        """Retrieve UTM token from local SQLite database"""
        start_time = time.time()
        
        try:
            with sqlite3.connect(self.db_path) as conn:
                cursor = conn.execute("""
                    SELECT token_id, code_owner_id, context_data, metadata, created_at, 
                           expires_at, current_owner, transfer_count, last_accessed, quantum_safe
                    FROM utm_tokens WHERE token_id = ?
                """, (token_id,))
                
                row = cursor.fetchone()
                if not row:
                    response_time = (time.time() - start_time) * 1000
                    return UTMStorageResult(
                        success=False,
                        error="Token not found",
                        backend_used=self.name,
                        response_time_ms=response_time
                    )
                
                # Decrypt data if quantum-safe crypto was used
                context_data = json.loads(row[2])
                if row[9]:  # quantum_safe
                    context_data = self._decrypt_data(context_data)
                
                token_data = {
                    "token_id": row[0],
                    "code_owner_id": row[1],
                    "context_data": context_data,
                    "metadata": json.loads(row[3]) if row[3] else {},
                    "created_at": row[4],
                    "expires_at": row[5],
                    "current_owner": row[6],
                    "transfer_count": row[7],
                    "last_accessed": row[8]
                }
                
                # Update last accessed time
                conn.execute("""
                    UPDATE utm_tokens SET last_accessed = ? WHERE token_id = ?
                """, (time.time(), token_id))
                conn.commit()
                
                response_time = (time.time() - start_time) * 1000
                return UTMStorageResult(
                    success=True,
                    data=token_data,
                    backend_used=self.name,
                    response_time_ms=response_time
                )
        except Exception as e:
            response_time = (time.time() - start_time) * 1000
            return UTMStorageResult(
                success=False,
                error=str(e),
                backend_used=self.name,
                response_time_ms=response_time
            )
    
    async def delete_utm_token(self, token_id: str) -> UTMStorageResult:
        """Delete UTM token from local SQLite database"""
        start_time = time.time()
        
        try:
            with sqlite3.connect(self.db_path) as conn:
                cursor = conn.execute("DELETE FROM utm_tokens WHERE token_id = ?", (token_id,))
                deleted_count = cursor.rowcount
                conn.commit()
            
            response_time = (time.time() - start_time) * 1000
            return UTMStorageResult(
                success=deleted_count > 0,
                data={"token_id": token_id, "deleted": deleted_count > 0},
                error=None if deleted_count > 0 else "Token not found",
                backend_used=self.name,
                response_time_ms=response_time
            )
        except Exception as e:
            response_time = (time.time() - start_time) * 1000
            return UTMStorageResult(
                success=False,
                error=str(e),
                backend_used=self.name,
                response_time_ms=response_time
            )
    
    async def list_utm_tokens(self, prefix: str = "", limit: int = 100) -> UTMStorageResult:
        """List UTM tokens from local SQLite database"""
        start_time = time.time()
        
        try:
            with sqlite3.connect(self.db_path) as conn:
                if prefix:
                    cursor = conn.execute("""
                        SELECT token_id, code_owner_id, created_at, expires_at, current_owner
                        FROM utm_tokens WHERE token_id LIKE ? ORDER BY created_at DESC LIMIT ?
                    """, (f"{prefix}%", limit))
                else:
                    cursor = conn.execute("""
                        SELECT token_id, code_owner_id, created_at, expires_at, current_owner
                        FROM utm_tokens ORDER BY created_at DESC LIMIT ?
                    """, (limit,))
                
                tokens = []
                for row in cursor.fetchall():
                    tokens.append({
                        "token_id": row[0],
                        "code_owner_id": row[1],
                        "created_at": row[2],
                        "expires_at": row[3],
                        "current_owner": row[4]
                    })
                
                response_time = (time.time() - start_time) * 1000
                return UTMStorageResult(
                    success=True,
                    data=tokens,
                    backend_used=self.name,
                    response_time_ms=response_time
                )
        except Exception as e:
            response_time = (time.time() - start_time) * 1000
            return UTMStorageResult(
                success=False,
                error=str(e),
                backend_used=self.name,
                response_time_ms=response_time
            )
    
    async def transfer_utm_token(self, token_id: str, target_ai_id: str, reason: str) -> UTMStorageResult:
        """Transfer UTM token in local SQLite database"""
        start_time = time.time()
        
        try:
            with sqlite3.connect(self.db_path) as conn:
                # Get current token data
                cursor = conn.execute("""
                    SELECT current_owner, transfer_count FROM utm_tokens WHERE token_id = ?
                """, (token_id,))
                
                row = cursor.fetchone()
                if not row:
                    response_time = (time.time() - start_time) * 1000
                    return UTMStorageResult(
                        success=False,
                        error="Token not found",
                        backend_used=self.name,
                        response_time_ms=response_time
                    )
                
                current_owner = row[0]
                transfer_count = row[1] + 1
                
                # Update token with new owner
                conn.execute("""
                    UPDATE utm_tokens 
                    SET current_owner = ?, transfer_count = ?, last_accessed = ?
                    WHERE token_id = ?
                """, (target_ai_id, transfer_count, time.time(), token_id))
                conn.commit()
                
                response_time = (time.time() - start_time) * 1000
                return UTMStorageResult(
                    success=True,
                    data={
                        "token_id": token_id,
                        "previous_owner": current_owner,
                        "new_owner": target_ai_id,
                        "transfer_count": transfer_count,
                        "transfer_reason": reason
                    },
                    backend_used=self.name,
                    response_time_ms=response_time
                )
        except Exception as e:
            response_time = (time.time() - start_time) * 1000
            return UTMStorageResult(
                success=False,
                error=str(e),
                backend_used=self.name,
                response_time_ms=response_time
            )

class FileStorageBackend(UTMStorageBackend):
    """File system storage backend"""
    
    def __init__(self, config: Dict[str, Any]):
        super().__init__(config)
        self.storage_dir = Path(config.get("storage_dir", "./utm_tokens"))
        self.storage_dir.mkdir(parents=True, exist_ok=True)
    
    async def store_utm_token(self, token_id: str, token_data: Dict[str, Any]) -> UTMStorageResult:
        """Store UTM token in file system"""
        start_time = time.time()
        
        try:
            # Encrypt data if quantum-safe crypto is enabled
            encrypted_data = self._encrypt_data(token_data)
            
            # Create file path
            file_path = self.storage_dir / f"{token_id}.json"
            
            # Write token data to file
            with open(file_path, 'w') as f:
                json.dump(encrypted_data, f, indent=2)
            
            response_time = (time.time() - start_time) * 1000
            return UTMStorageResult(
                success=True,
                data={"token_id": token_id, "stored": True, "file_path": str(file_path)},
                backend_used=self.name,
                response_time_ms=response_time
            )
        except Exception as e:
            response_time = (time.time() - start_time) * 1000
            return UTMStorageResult(
                success=False,
                error=str(e),
                backend_used=self.name,
                response_time_ms=response_time
            )
    
    async def retrieve_utm_token(self, token_id: str) -> UTMStorageResult:
        """Retrieve UTM token from file system"""
        start_time = time.time()
        
        try:
            file_path = self.storage_dir / f"{token_id}.json"
            
            if not file_path.exists():
                response_time = (time.time() - start_time) * 1000
                return UTMStorageResult(
                    success=False,
                    error="Token not found",
                    backend_used=self.name,
                    response_time_ms=response_time
                )
            
            # Read token data from file
            with open(file_path, 'r') as f:
                encrypted_data = json.load(f)
            
            # Decrypt data if quantum-safe crypto was used
            if encrypted_data.get("quantum_safe", False):
                token_data = self._decrypt_data(encrypted_data)
            else:
                token_data = encrypted_data
            
            response_time = (time.time() - start_time) * 1000
            return UTMStorageResult(
                success=True,
                data=token_data,
                backend_used=self.name,
                response_time_ms=response_time
            )
        except Exception as e:
            response_time = (time.time() - start_time) * 1000
            return UTMStorageResult(
                success=False,
                error=str(e),
                backend_used=self.name,
                response_time_ms=response_time
            )
    
    async def delete_utm_token(self, token_id: str) -> UTMStorageResult:
        """Delete UTM token from file system"""
        start_time = time.time()
        
        try:
            file_path = self.storage_dir / f"{token_id}.json"
            
            if file_path.exists():
                file_path.unlink()
                deleted = True
            else:
                deleted = False
            
            response_time = (time.time() - start_time) * 1000
            return UTMStorageResult(
                success=deleted,
                data={"token_id": token_id, "deleted": deleted},
                error=None if deleted else "Token not found",
                backend_used=self.name,
                response_time_ms=response_time
            )
        except Exception as e:
            response_time = (time.time() - start_time) * 1000
            return UTMStorageResult(
                success=False,
                error=str(e),
                backend_used=self.name,
                response_time_ms=response_time
            )
    
    async def list_utm_tokens(self, prefix: str = "", limit: int = 100) -> UTMStorageResult:
        """List UTM tokens from file system"""
        start_time = time.time()
        
        try:
            tokens = []
            count = 0
            
            for file_path in self.storage_dir.glob("*.json"):
                if count >= limit:
                    break
                
                token_id = file_path.stem
                
                if prefix and not token_id.startswith(prefix):
                    continue
                
                try:
                    with open(file_path, 'r') as f:
                        token_data = json.load(f)
                    
                    tokens.append({
                        "token_id": token_id,
                        "code_owner_id": token_data.get("code_owner_id", ""),
                        "created_at": token_data.get("created_at", 0),
                        "expires_at": token_data.get("expires_at", 0),
                        "current_owner": token_data.get("current_owner", "")
                    })
                    count += 1
                except Exception as e:
                    logger.warning(f"Failed to read token file {file_path}: {e}")
                    continue
            
            # Sort by creation time (newest first)
            tokens.sort(key=lambda x: x.get("created_at", 0), reverse=True)
            
            response_time = (time.time() - start_time) * 1000
            return UTMStorageResult(
                success=True,
                data=tokens,
                backend_used=self.name,
                response_time_ms=response_time
            )
        except Exception as e:
            response_time = (time.time() - start_time) * 1000
            return UTMStorageResult(
                success=False,
                error=str(e),
                backend_used=self.name,
                response_time_ms=response_time
            )
    
    async def transfer_utm_token(self, token_id: str, target_ai_id: str, reason: str) -> UTMStorageResult:
        """Transfer UTM token in file system"""
        start_time = time.time()
        
        try:
            file_path = self.storage_dir / f"{token_id}.json"
            
            if not file_path.exists():
                response_time = (time.time() - start_time) * 1000
                return UTMStorageResult(
                    success=False,
                    error="Token not found",
                    backend_used=self.name,
                    response_time_ms=response_time
                )
            
            # Read current token data
            with open(file_path, 'r') as f:
                token_data = json.load(f)
            
            # Update token data
            previous_owner = token_data.get("current_owner", "")
            token_data["current_owner"] = target_ai_id
            token_data["transfer_count"] = token_data.get("transfer_count", 0) + 1
            token_data["last_transfer"] = time.time()
            token_data["transfer_reason"] = reason
            
            # Write updated token data
            with open(file_path, 'w') as f:
                json.dump(token_data, f, indent=2)
            
            response_time = (time.time() - start_time) * 1000
            return UTMStorageResult(
                success=True,
                data={
                    "token_id": token_id,
                    "previous_owner": previous_owner,
                    "new_owner": target_ai_id,
                    "transfer_count": token_data["transfer_count"],
                    "transfer_reason": reason
                },
                backend_used=self.name,
                response_time_ms=response_time
            )
        except Exception as e:
            response_time = (time.time() - start_time) * 1000
            return UTMStorageResult(
                success=False,
                error=str(e),
                backend_used=self.name,
                response_time_ms=response_time
            )

class UTMStorageManager:
    """UTM Storage Manager for coordinating multiple backends"""
    
    def __init__(self, config: UTMStorageConfig):
        self.config = config
        self.backends = {}
        self.primary_backend = None
        self.fallback_backends = []
        self._init_backends()
    
    def _init_backends(self):
        """Initialize storage backends"""
        # Initialize primary backend
        if self.config.primary_backend == "local":
            self.primary_backend = LocalStorageBackend(self.config.local_config)
        elif self.config.primary_backend == "file":
            self.primary_backend = FileStorageBackend(self.config.file_config)
        else:
            raise ValueError(f"Unsupported primary backend: {self.config.primary_backend}")
        
        self.backends[self.config.primary_backend] = self.primary_backend
        
        # Initialize fallback backends
        for backend_name in self.config.fallback_backends:
            if backend_name == "local" and backend_name not in self.backends:
                self.fallback_backends.append(LocalStorageBackend(self.config.local_config))
                self.backends["local"] = self.fallback_backends[-1]
            elif backend_name == "file" and backend_name not in self.backends:
                self.fallback_backends.append(FileStorageBackend(self.config.file_config))
                self.backends["file"] = self.fallback_backends[-1]
    
    async def store_utm_token(self, token_id: str, token_data: Dict[str, Any]) -> UTMStorageResult:
        """Store UTM token using primary backend with fallback"""
        # Try primary backend first
        result = await self.primary_backend.store_utm_token(token_id, token_data)
        
        if result.success:
            return result
        
        # Try fallback backends
        for backend in self.fallback_backends:
            fallback_result = await backend.store_utm_token(token_id, token_data)
            if fallback_result.success:
                logger.warning(f"Primary backend failed, used fallback: {backend.name}")
                return fallback_result
        
        return result  # Return original error if all backends failed
    
    async def retrieve_utm_token(self, token_id: str) -> UTMStorageResult:
        """Retrieve UTM token using primary backend with fallback"""
        # Try primary backend first
        result = await self.primary_backend.retrieve_utm_token(token_id)
        
        if result.success:
            return result
        
        # Try fallback backends
        for backend in self.fallback_backends:
            fallback_result = await backend.retrieve_utm_token(token_id)
            if fallback_result.success:
                logger.warning(f"Primary backend failed, used fallback: {backend.name}")
                return fallback_result
        
        return result  # Return original error if all backends failed
    
    async def delete_utm_token(self, token_id: str) -> UTMStorageResult:
        """Delete UTM token from all backends"""
        results = []
        
        # Delete from primary backend
        result = await self.primary_backend.delete_utm_token(token_id)
        results.append(result)
        
        # Delete from fallback backends
        for backend in self.fallback_backends:
            fallback_result = await backend.delete_utm_token(token_id)
            results.append(fallback_result)
        
        # Return success if any backend successfully deleted the token
        for result in results:
            if result.success:
                return result
        
        return results[0]  # Return first error if all failed
    
    async def list_utm_tokens(self, prefix: str = "", limit: int = 100) -> UTMStorageResult:
        """List UTM tokens from primary backend"""
        return await self.primary_backend.list_utm_tokens(prefix, limit)
    
    async def transfer_utm_token(self, token_id: str, target_ai_id: str, reason: str) -> UTMStorageResult:
        """Transfer UTM token using primary backend with fallback"""
        # Try primary backend first
        result = await self.primary_backend.transfer_utm_token(token_id, target_ai_id, reason)
        
        if result.success:
            return result
        
        # Try fallback backends
        for backend in self.fallback_backends:
            fallback_result = await backend.transfer_utm_token(token_id, target_ai_id, reason)
            if fallback_result.success:
                logger.warning(f"Primary backend failed, used fallback: {backend.name}")
                return fallback_result
        
        return result  # Return original error if all backends failed
    
    async def cleanup_expired_tokens(self) -> UTMStorageResult:
        """Cleanup expired tokens from all backends"""
        cleanup_results = []
        
        # Cleanup from primary backend
        if hasattr(self.primary_backend, 'cleanup_expired_tokens'):
            result = await self.primary_backend.cleanup_expired_tokens()
            cleanup_results.append(result)
        
        # Cleanup from fallback backends
        for backend in self.fallback_backends:
            if hasattr(backend, 'cleanup_expired_tokens'):
                result = await backend.cleanup_expired_tokens()
                cleanup_results.append(result)
        
        # Aggregate results
        total_cleaned = sum(r.data.get("cleaned_count", 0) for r in cleanup_results if r.success)
        
        return UTMStorageResult(
            success=True,
            data={"total_cleaned": total_cleaned, "backend_results": cleanup_results},
            backend_used="multiple"
        )

# Factory functions
def create_oss_config(
    primary_backend: str = "local",
    fallback_backends: List[str] = None,
    local_config: Dict[str, Any] = None,
    file_config: Dict[str, Any] = None,
    quantum_safe_enabled: bool = False
) -> UTMStorageConfig:
    """Create OSS-compatible UTM storage configuration"""
    if fallback_backends is None:
        fallback_backends = ["file"]
    
    if local_config is None:
        local_config = {"db_path": "./utm_tokens.db"}
    
    if file_config is None:
        file_config = {"storage_dir": "./utm_tokens"}
    
    return UTMStorageConfig(
        backend_type="oss",
        primary_backend=primary_backend,
        fallback_backends=fallback_backends,
        local_config=local_config,
        file_config=file_config,
        quantum_safe_config={"enabled": quantum_safe_enabled}
    )

def create_utm_storage_manager(config: UTMStorageConfig) -> UTMStorageManager:
    """Create UTM storage manager with given configuration"""
    return UTMStorageManager(config)

# Example usage
if __name__ == "__main__":
    # Create OSS configuration
    config = create_oss_config(
        primary_backend="local",
        fallback_backends=["file"],
        quantum_safe_enabled=True
    )
    
    # Create storage manager
    storage_manager = create_utm_storage_manager(config)
    
    # Example token data
    token_data = {
        "code_owner_id": "test-agent-123",
        "context_data": {"test": "data", "timestamp": time.time()},
        "metadata": {"description": "Test token"},
        "created_at": time.time(),
        "expires_at": time.time() + 3600,
        "current_owner": "test-agent-123",
        "transfer_count": 0
    }
    
    async def test_storage():
        # Test storing token
        result = await storage_manager.store_utm_token("test-token-123", token_data)
        print(f"Store result: {result}")
        
        # Test retrieving token
        result = await storage_manager.retrieve_utm_token("test-token-123")
        print(f"Retrieve result: {result}")
        
        # Test listing tokens
        result = await storage_manager.list_utm_tokens()
        print(f"List result: {result}")
        
        # Test transferring token
        result = await storage_manager.transfer_utm_token("test-token-123", "target-agent-456", "Test transfer")
        print(f"Transfer result: {result}")
        
        # Test deleting token
        result = await storage_manager.delete_utm_token("test-token-123")
        print(f"Delete result: {result}")
    
    # Run test
    asyncio.run(test_storage())
