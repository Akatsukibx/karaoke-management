export class WsClient {
  constructor({ role = 'remote', pin = '', onMessage = () => {}, onStatus = () => {}, onAuthError = () => {} } = {}) {
    this.role = role;
    this.pin = pin;
    this.onMessage = onMessage;
    this.onStatus = onStatus;
    this.onAuthError = onAuthError;
    this.ws = null;
    this.closedManually = false;
    this.reconnectDelay = 1000;
    this.reconnectTimer = null;
    this.pingTimer = null;
  }

  connect() {
    this.closedManually = false;
    this._clearTimers();

    const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const url = `${proto}//${window.location.host}/ws?pin=${encodeURIComponent(this.pin)}&role=${encodeURIComponent(this.role)}`;

    this.onStatus('connecting');
    const ws = new WebSocket(url);
    this.ws = ws;

    ws.addEventListener('open', () => {
      this.reconnectDelay = 1000;
      this.onStatus('connected');
      this.pingTimer = setInterval(() => {
        this.send({ type: 'PING' });
      }, 20000);
    });

    ws.addEventListener('message', (event) => {
      try {
        const data = JSON.parse(event.data);
        this.onMessage(data);
      } catch {
        // Ignore malformed payloads
      }
    });

    ws.addEventListener('close', (event) => {
      this._clearPing();
      if (event.code === 4001) {
        this.closedManually = true;
        this.onStatus('auth_error');
        this.onAuthError();
        return;
      }
      if (!this.closedManually) {
        this.onStatus('reconnecting');
        const delay = this.reconnectDelay;
        this.reconnectDelay = Math.min(5000, Math.round(this.reconnectDelay * 1.6));
        this.reconnectTimer = setTimeout(() => this.connect(), delay);
      } else {
        this.onStatus('closed');
      }
    });

    ws.addEventListener('error', () => {
      // Close event handles reconnect
    });
  }

  send(payload) {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify(payload));
      return true;
    }
    return false;
  }

  close() {
    this.closedManually = true;
    this._clearTimers();
    if (this.ws) {
      try {
        this.ws.close();
      } catch {
        // Ignore
      }
      this.ws = null;
    }
  }

  _clearPing() {
    if (this.pingTimer) {
      clearInterval(this.pingTimer);
      this.pingTimer = null;
    }
  }

  _clearTimers() {
    this._clearPing();
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
  }
}
