import { useState, type FormEvent } from 'react';
import { AlertCircle, ChevronDown, Download, LoaderCircle, PlugZap, Server } from 'lucide-react';
import type { DownloaderDto, DownloaderInput, DownloaderType } from '../../../shared/types';
import { api, getErrorMessage } from '../api';
import { Modal } from './Modal';
import { Switch } from './Switch';

interface DownloaderModalProps {
  downloader: DownloaderDto | null;
  initialType?: DownloaderType;
  onClose: () => void;
  onSaved: (downloader: DownloaderDto, created: boolean) => void;
}

interface TestResult {
  ok: boolean;
  message: string;
}

const PRIORITIES = [
  { value: 0, label: 'Normal' },
  { value: 50, label: 'High' },
  { value: 100, label: 'Very high' },
  { value: 900, label: 'Force' },
  { value: -50, label: 'Low' },
  { value: -100, label: 'Very low' },
];

export function DownloaderModal({ downloader, initialType = 'sabnzbd', onClose, onSaved }: DownloaderModalProps) {
  const editing = Boolean(downloader);
  const [type, setType] = useState<DownloaderType>(downloader?.type ?? initialType);
  const [name, setName] = useState(downloader?.name ?? (initialType === 'sabnzbd' ? 'SABnzbd' : 'NZBGet'));
  const [url, setUrl] = useState(downloader?.url ?? '');
  const [apiKey, setApiKey] = useState('');
  const [username, setUsername] = useState(downloader?.username ?? '');
  const [password, setPassword] = useState('');
  const [category, setCategory] = useState(downloader?.category ?? '');
  const [priority, setPriority] = useState(String(downloader?.priority ?? 0));
  const [enabled, setEnabled] = useState(downloader?.enabled ?? true);
  const [loginOpen, setLoginOpen] = useState(Boolean(downloader?.username));
  const [error, setError] = useState<string | null>(null);
  const [testResult, setTestResult] = useState<TestResult | null>(null);
  const [testing, setTesting] = useState(false);
  const [saving, setSaving] = useState(false);

  const busy = testing || saving;

  function clearFeedback() {
    setError(null);
    setTestResult(null);
  }

  function chooseType(next: DownloaderType) {
    if (editing || next === type) return;
    setType(next);
    clearFeedback();
    if (!name.trim() || name === 'SABnzbd' || name === 'NZBGet') {
      setName(next === 'sabnzbd' ? 'SABnzbd' : 'NZBGet');
    }
    setLoginOpen(false);
    setUsername('');
    setPassword('');
  }

  function buildPayload(): DownloaderInput | null {
    if (!name.trim()) {
      setError('Give this download client a name.');
      return null;
    }
    if (!url.trim()) {
      setError(type === 'sabnzbd' ? 'Enter the SABnzbd URL.' : 'Enter the NZBGet URL.');
      return null;
    }
    if (type === 'sabnzbd' && !editing && !apiKey.trim()) {
      setError('SABnzbd needs its API key. Find it in SABnzbd under Config › General.');
      return null;
    }
    const parsedPriority = Number.parseInt(priority, 10);
    if (type === 'nzbget' && (!Number.isFinite(parsedPriority) || parsedPriority < -100 || parsedPriority > 900)) {
      setError('Choose a valid NZBGet priority.');
      return null;
    }
    return {
      name: name.trim(),
      type,
      url: url.trim(),
      apiKey: type === 'sabnzbd' ? apiKey.trim() || undefined : undefined,
      username: type === 'sabnzbd' ? username.trim() : username.trim(),
      password: password || undefined,
      category: category.trim(),
      priority: type === 'nzbget' ? parsedPriority : 0,
      enabled,
    };
  }

  async function handleTest() {
    clearFeedback();
    const payload = buildPayload();
    if (!payload) return;
    setTesting(true);
    try {
      const result = await api.downloaders.testInput(payload, downloader?.id);
      setTestResult({ ok: true, message: result.message ?? 'Connection works.' });
    } catch (caught) {
      setTestResult({ ok: false, message: getErrorMessage(caught) });
    } finally {
      setTesting(false);
    }
  }

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    clearFeedback();
    const payload = buildPayload();
    if (!payload) return;
    setSaving(true);
    try {
      const saved = downloader ? await api.downloaders.update(downloader.id, payload) : await api.downloaders.create(payload);
      onSaved(saved, !downloader);
    } catch (caught) {
      setError(getErrorMessage(caught));
    } finally {
      setSaving(false);
    }
  }

  return (
    <Modal
      eyebrow={editing ? 'Delivery settings' : 'New download client'}
      title={editing ? `Edit ${downloader?.name}` : 'Add a download client'}
      description="Usenet Wire downloads each NZB, then uploads it to your client. If that fails, it sends the link instead."
      busy={saving}
      onClose={onClose}
      footer={
        <>
          <button type="button" className="btn btn-secondary" onClick={() => void handleTest()} disabled={busy}>
            {testing ? <LoaderCircle size={16} className="spin" /> : <PlugZap size={16} />}
            {testing ? 'Testing…' : 'Test connection'}
          </button>
          <div className="foot-right">
            <button type="button" className="btn btn-ghost" onClick={onClose} disabled={saving}>
              Cancel
            </button>
            <button type="submit" form="downloader-form" className="btn btn-primary" disabled={busy}>
              {saving ? <LoaderCircle size={16} className="spin" /> : null}
              {saving ? 'Saving…' : editing ? 'Save changes' : 'Add download client'}
            </button>
          </div>
        </>
      }
    >
      <form id="downloader-form" className="form-stack" onSubmit={(event) => void handleSubmit(event)} noValidate>
        {error ? (
          <div className="form-error" role="alert">
            <AlertCircle size={17} />
            <span>{error}</span>
          </div>
        ) : null}

        <div className="field">
          <span className="field-label">Client</span>
          <div className="kind-picker" role="radiogroup" aria-label="Download client type">
            <button
              type="button"
              role="radio"
              aria-checked={type === 'sabnzbd'}
              className={`kind-option ${type === 'sabnzbd' ? 'is-selected' : ''}`}
              onClick={() => chooseType('sabnzbd')}
              disabled={editing}
            >
              <span className="kind-option-icon">
                <Download size={19} />
              </span>
              <span className="kind-option-text">
                <strong>SABnzbd</strong>
                <small>Connects with your SABnzbd API key.</small>
              </span>
            </button>
            <button
              type="button"
              role="radio"
              aria-checked={type === 'nzbget'}
              className={`kind-option ${type === 'nzbget' ? 'is-selected' : ''}`}
              onClick={() => chooseType('nzbget')}
              disabled={editing}
            >
              <span className="kind-option-icon">
                <Server size={19} />
              </span>
              <span className="kind-option-text">
                <strong>NZBGet</strong>
                <small>Connects with your Control username and password.</small>
              </span>
            </button>
          </div>
        </div>

        <div className="note">
          {type === 'sabnzbd' ? (
            <>
              <Download size={17} aria-hidden="true" />
              <p>
                SABnzbd uses the API key from <strong>Config › General</strong>. A username and password are only needed if you added a
                login to the SABnzbd web interface.
              </p>
            </>
          ) : (
            <>
              <Server size={17} aria-hidden="true" />
              <p>
                NZBGet has no API key. It uses the username and password from <strong>Settings › Control</strong>, over its JSON-RPC
                endpoint on port 6789.
              </p>
            </>
          )}
        </div>

        <div className="field-grid">
          <label className="field">
            <span className="field-label">Name</span>
            <input
              className="input"
              value={name}
              onChange={(event) => {
                setName(event.target.value);
                clearFeedback();
              }}
              placeholder={type === 'sabnzbd' ? 'e.g. SABnzbd' : 'e.g. NZBGet'}
              maxLength={80}
              autoFocus
              disabled={saving}
            />
          </label>
          <label className="field">
            <span className="field-label">{type === 'sabnzbd' ? 'SABnzbd URL' : 'NZBGet URL'}</span>
            <input
              className="input"
              value={url}
              onChange={(event) => {
                setUrl(event.target.value);
                clearFeedback();
              }}
              placeholder={type === 'sabnzbd' ? 'http://localhost:8080' : 'http://localhost:6789'}
              inputMode="url"
              autoComplete="off"
              spellCheck={false}
              disabled={saving}
            />
            <span className="field-help">{type === 'sabnzbd' ? '/api is added for you.' : '/jsonrpc is added for you.'}</span>
          </label>
        </div>

        {type === 'sabnzbd' ? (
          <label className="field">
            <span className="field-label">
              API key
              {editing && downloader?.apiKeyHint ? <span className="field-saved">Saved {downloader.apiKeyHint}</span> : null}
            </span>
            <input
              className="input"
              type="password"
              value={apiKey}
              onChange={(event) => {
                setApiKey(event.target.value);
                clearFeedback();
              }}
              placeholder={editing ? 'Leave blank to keep the saved key' : 'Paste your SABnzbd API key'}
              autoComplete="new-password"
              spellCheck={false}
              disabled={saving}
            />
            <span className="field-help">{editing ? 'Only enter a key if you want to replace the saved one.' : 'Stored encrypted on this machine.'}</span>
          </label>
        ) : (
          <div className="field-grid">
            <label className="field">
              <span className="field-label">Username</span>
              <input
                className="input"
                value={username}
                onChange={(event) => {
                  setUsername(event.target.value);
                  clearFeedback();
                }}
                placeholder="nzbget"
                autoComplete="off"
                spellCheck={false}
                disabled={saving}
              />
              <span className="field-help">From Settings › Control in NZBGet. Leave blank if auth is off.</span>
            </label>
            <label className="field">
              <span className="field-label">
                Password
                {editing && downloader?.hasPassword ? <span className="field-saved">Saved</span> : null}
              </span>
              <input
                className="input"
                type="password"
                value={password}
                onChange={(event) => {
                  setPassword(event.target.value);
                  clearFeedback();
                }}
                placeholder={editing ? 'Leave blank to keep the saved password' : 'Control password'}
                autoComplete="new-password"
                disabled={saving}
              />
              <span className="field-help">{editing ? 'Only enter a password to replace the saved one.' : 'Stored encrypted on this machine.'}</span>
            </label>
          </div>
        )}

        {type === 'sabnzbd' ? (
          <div className="disclosure-wrap">
            <button
              type="button"
              className={`disclosure ${loginOpen ? 'is-open' : ''}`}
              aria-expanded={loginOpen}
              onClick={() => setLoginOpen((open) => !open)}
            >
              <ChevronDown size={16} aria-hidden="true" />
              Optional web login
              <span className="disclosure-hint">Only for a password-protected SABnzbd</span>
            </button>
            {loginOpen ? (
              <div className="advanced-panel">
                <div className="field-grid">
                  <label className="field">
                    <span className="field-label">Username</span>
                    <input
                      className="input"
                      value={username}
                      onChange={(event) => {
                        setUsername(event.target.value);
                        clearFeedback();
                      }}
                      autoComplete="off"
                      spellCheck={false}
                      disabled={saving}
                    />
                  </label>
                  <label className="field">
                    <span className="field-label">
                      Password
                      {editing && downloader?.hasPassword ? <span className="field-saved">Saved</span> : null}
                    </span>
                    <input
                      className="input"
                      type="password"
                      value={password}
                      onChange={(event) => {
                        setPassword(event.target.value);
                        clearFeedback();
                      }}
                      placeholder={editing ? 'Leave blank to keep the saved password' : ''}
                      autoComplete="new-password"
                      disabled={saving}
                    />
                  </label>
                </div>
              </div>
            ) : null}
          </div>
        ) : null}

        <div className="field-grid">
          <label className="field">
            <span className="field-label">Category</span>
            <input
              className="input"
              value={category}
              onChange={(event) => {
                setCategory(event.target.value);
                clearFeedback();
              }}
              placeholder="Default category"
              maxLength={80}
              spellCheck={false}
              disabled={saving}
            />
            <span className="field-help">Optional. The label your client uses, for example movies or tv.</span>
          </label>
          {type === 'nzbget' ? (
            <label className="field">
              <span className="field-label">Priority</span>
              <select
                className="input select-input"
                value={priority}
                onChange={(event) => {
                  setPriority(event.target.value);
                  clearFeedback();
                }}
                disabled={saving}
              >
                {PRIORITIES.map((option) => (
                  <option key={option.value} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </select>
              <span className="field-help">Used when NZBGet queues the download.</span>
            </label>
          ) : (
            <div className="field field-filler" aria-hidden="true" />
          )}
        </div>

        <div className="switch-row">
          <div>
            <strong>Enabled</strong>
            <small>Show this client in the Send menu on the wire.</small>
          </div>
          <Switch checked={enabled} onChange={setEnabled} label="Enable download client" disabled={saving} />
        </div>

        {testResult ? (
          <div className={`inline-result ${testResult.ok ? 'is-ok' : 'is-bad'}`} role="status">
            {testResult.ok ? <span className="status-dot ok" aria-hidden="true" /> : <AlertCircle size={16} aria-hidden="true" />}
            <span>{testResult.message}</span>
          </div>
        ) : null}
      </form>
    </Modal>
  );
}
