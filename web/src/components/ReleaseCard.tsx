import { useState } from 'react';
import { ArrowUpRight, Download, Layers, LoaderCircle, Send, X } from 'lucide-react';
import type { DownloaderDto, FeedItemDto } from '../../../shared/types';
import {
  categoryClass,
  DOWNLOADER_LABEL,
  DOWNLOADER_MARK,
  formatBytes,
  formatNumber,
  formatRelative,
  INDEXER_KIND_MARK,
} from '../format';

interface ReleaseCardProps {
  item: FeedItemDto;
  downloaders: DownloaderDto[];
  onSend: (ref: string, downloaderId: string) => Promise<boolean>;
  goToDelivery: () => void;
}

export function ReleaseCard({ item, downloaders, onSend, goToDelivery }: ReleaseCardProps) {
  const [open, setOpen] = useState(false);
  const [selectedRef, setSelectedRef] = useState(item.sources[0]?.ref ?? '');
  const [sendingId, setSendingId] = useState<string | null>(null);
  const chosenSource = item.sources.find((source) => source.ref === selectedRef) ?? item.sources[0];
  const trayId = `send-tray-${item.id}`;
  const busy = sendingId !== null;
  const shownSources = item.sources.slice(0, 3);
  const hiddenSources = item.sources.length - shownSources.length;

  async function handleSend(downloaderId: string) {
    if (!chosenSource || busy) return;
    setSendingId(downloaderId);
    const ok = await onSend(chosenSource.ref, downloaderId);
    setSendingId(null);
    if (ok) setOpen(false);
  }

  const metaBits: string[] = [formatRelative(item.publishedAt)];
  if (item.sizeBytes !== null) metaBits.push(formatBytes(item.sizeBytes));
  if (item.grabs !== null) metaBits.push(`${formatNumber(item.grabs)} grabs`);

  return (
    <article className={`release ${open ? 'is-open' : ''} ${item.isNew ? 'is-new' : ''}`} data-bucket={item.bucketId}>
      <div className="release-rail" aria-hidden="true" />
      <div className="release-body">
        <div className="release-meta">
          <span className={`category-tag ${categoryClass(item.bucketId)}`}>{item.categoryLabel}</span>
          {item.isNew ? <span className="new-tag">New</span> : null}
          {item.releaseGroup ? (
            <span className="group-tag" title={`Release group ${item.releaseGroup}`}>
              Group <strong>{item.releaseGroup}</strong>
            </span>
          ) : null}
          <span className="release-meta-text">{metaBits.join(' · ')}</span>
        </div>
        <h3 className="release-title">{item.title}</h3>
        <div className="release-sources">
          {item.sourceCount > 1 ? (
            <span className="source-count">
              <Layers size={13} aria-hidden="true" />
              {item.sourceCount} sources
            </span>
          ) : null}
          <span className="source-chips">
            {shownSources.map((source) => (
              <span key={source.ref} className={`source-chip kind-${source.indexerKind}`} title={`${source.indexerName} · ${formatBytes(source.sizeBytes)}`}>
                <span className="source-mark" aria-hidden="true">
                  {INDEXER_KIND_MARK[source.indexerKind]}
                </span>
                {source.indexerName}
              </span>
            ))}
            {hiddenSources > 0 ? <span className="source-more">+{hiddenSources}</span> : null}
          </span>
        </div>
      </div>

      <div className="release-action">
        <button type="button" className={`btn-send ${open ? 'is-active' : ''}`} aria-expanded={open} aria-controls={trayId} onClick={() => setOpen((value) => !value)}>
          {open ? <X size={15} /> : <Send size={15} />}
          {open ? 'Close' : 'Send'}
        </button>
      </div>

      {open ? (
        <div className="send-tray" id={trayId}>
          <div className="tray-head">
            <div>
              <span className="tray-kicker">Quick send</span>
              <p>The server fetches the NZB with your indexer key, then hands it to the client you choose.</p>
            </div>
            <button type="button" className="icon-btn tray-close" aria-label="Close send options" onClick={() => setOpen(false)} disabled={busy}>
              <X size={17} />
            </button>
          </div>

          {item.sources.length > 1 ? (
            <div className="tray-group">
              <span className="tray-label">Source</span>
              <div className="source-options" role="group" aria-label="Choose a source indexer">
                {item.sources.map((source) => {
                  const active = chosenSource?.ref === source.ref;
                  return (
                    <button
                      key={source.ref}
                      type="button"
                      className={`source-option ${active ? 'is-selected' : ''}`}
                      aria-pressed={active}
                      disabled={busy}
                      onClick={() => setSelectedRef(source.ref)}
                    >
                      <span className="source-mark" aria-hidden="true">
                        {INDEXER_KIND_MARK[source.indexerKind]}
                      </span>
                      <span className="source-option-name">{source.indexerName}</span>
                      <span className="source-option-size">{formatBytes(source.sizeBytes)}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          ) : null}

          <div className="tray-group">
            <span className="tray-label">Send to</span>
            {downloaders.length === 0 ? (
              <div className="tray-empty">
                <p>No download client is ready yet. Add SABnzbd or NZBGet to send releases.</p>
                <button type="button" className="btn btn-secondary btn-small" onClick={goToDelivery}>
                  <Download size={15} />
                  Set up delivery
                </button>
              </div>
            ) : (
              <div className="delivery-options">
                {downloaders.map((downloader) => (
                  <button
                    key={downloader.id}
                    type="button"
                    className="delivery-option"
                    disabled={busy}
                    onClick={() => void handleSend(downloader.id)}
                  >
                    <span className={`client-mark client-${downloader.type}`} aria-hidden="true">
                      {DOWNLOADER_MARK[downloader.type]}
                    </span>
                    <span className="delivery-option-text">
                      <strong>{downloader.name}</strong>
                      <small>
                        {DOWNLOADER_LABEL[downloader.type]}
                        {downloader.category ? ` · ${downloader.category}` : ''}
                      </small>
                    </span>
                    {sendingId === downloader.id ? (
                      <LoaderCircle size={17} className="spin" aria-label="Sending" />
                    ) : (
                      <ArrowUpRight size={17} aria-hidden="true" />
                    )}
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>
      ) : null}
    </article>
  );
}
