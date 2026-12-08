import React, { useEffect, useState, useCallback } from 'react';
import { apiReq, fetchProtectedBlob, mediaUrl } from '../api';
import { cacheGet, cacheSet, blobGet, blobSet, blobDelete } from '../db';

export default function NotesTab({ online, syncTick }) {
  const [notes, setNotes] = useState([]);
  const [q, setQ] = useState('');
  const [view, setView] = useState('all');
  const [savedMap, setSavedMap] = useState({});
  const [busyId, setBusyId] = useState(null);
  const [preview, setPreview] = useState(null);

  const loadSavedMeta = useCallback(async () => {
    const m = (await cacheGet('saved_notes_meta')) || {};
    setSavedMap(m);
  }, []);

  const loadNotes = useCallback(async (query = q) => {
    const key = 'notes_' + (query || 'all');
    const cached = await cacheGet(key);
    if (cached) setNotes(cached);
    if (!navigator.onLine) return;
    try {
      const res = await apiReq(`/notes?q=${encodeURIComponent(query)}`);
      setNotes(res.notes || []);
      await cacheSet(key, res.notes || []);
    } catch {}
  }, [q]);

  useEffect(() => {
    loadSavedMeta();
    loadNotes('');
  }, [loadSavedMeta, loadNotes, syncTick]);

  async function saveOffline(n) {
    if (!n.file_url) return;
    if (!navigator.onLine) return alert('Dosyayı kasaya indirmek için internet gerekli.');
    setBusyId(n.id);
    try {
      const { blob, mime } = await fetchProtectedBlob(n.file_url);
      await blobSet('note:' + n.id, blob, mime);
      const next = { ...savedMap, [n.id]: { ...n, saved_mime: mime, saved_at: Date.now() } };
      setSavedMap(next);
      await cacheSet('saved_notes_meta', next);
    } catch (err) {
      alert(err.message || 'İndirilemedi.');
    } finally {
      setBusyId(null);
    }
  }

  async function removeOffline(id) {
    await blobDelete('note:' + id);
    const next = { ...savedMap };
    delete next[id];
    setSavedMap(next);
    await cacheSet('saved_notes_meta', next);
  }

  async function openNote(n) {
    const stored = await blobGet('note:' + n.id);
    if (stored && stored.blob) {
      const objUrl = URL.createObjectURL(stored.blob);
      const mime = stored.mime || stored.blob.type || '';
      if (mime.startsWith('image/')) {
        setPreview({ title: n.title, url: objUrl, type: 'image' });
      } else {
        setPreview({ title: n.title, url: objUrl, type: 'doc', filename: `${n.course_code || 'not'}_${n.id}.pdf` });
      }
      return;
    }
    if (!navigator.onLine) {
      alert('Bu not henüz çevrimdışı kasaya kaydedilmedi.');
      return;
    }
    window.open(mediaUrl(n.file_url), '_blank', 'noopener,noreferrer');
  }

  const savedList = Object.values(savedMap);
  const shown = view === 'vault' ? savedList : notes;

  return (
    <div>
      <div className="chips">
        <button className={`chip ${view === 'all' ? 'active' : ''}`} onClick={() => setView('all')}>
          Tüm Notlar
        </button>
        <button className={`chip ${view === 'vault' ? 'active' : ''}`} onClick={() => setView('vault')}>
          📥 Çevrimdışı Kasam ({savedList.length})
        </button>
      </div>

      {view === 'all' && (
        <form onSubmit={(e) => { e.preventDefault(); loadNotes(q); }} style={{ display: 'flex', gap: 8, marginBottom: 11 }}>
          <input className="input" placeholder="Ders adı veya kodu (örn: PHYS 101)..." value={q} onChange={(e) => setQ(e.target.value)} />
          <button className="primary-btn" type="submit">Ara</button>
        </form>
      )}

      {shown.length === 0 ? (
        <div className="card" style={{ textAlign: 'center', color: 'var(--muted)' }}>
          {view === 'vault' ? 'Henüz çevrimdışı kaydedilen ders notun yok.' : 'Not bulunamadı.'}
        </div>
      ) : (
        shown.map((n) => {
          const isSaved = !!savedMap[n.id];
          return (
            <div className="card" key={n.id}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 8 }}>
                <div>
                  <div style={{ fontWeight: 800, fontSize: 15 }}>{n.title}</div>
                  <div style={{ fontSize: 12, color: 'var(--muted)', marginTop: 3 }}>
                    {[n.course_code, n.course, n.department].filter(Boolean).join(' • ')}
                  </div>
                </div>
                <span className="badge-pill">{Number(n.price) > 0 ? `${n.price} TL` : 'Ücretsiz'}</span>
              </div>
              {n.description && <div style={{ fontSize: 13, marginTop: 7, color: '#d1d5db' }}>{n.description}</div>}
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: 10, gap: 6, flexWrap: 'wrap' }}>
                <span style={{ fontSize: 12, color: 'var(--muted)' }}>@{n.username}</span>
                {n.file_url && (
                  <div style={{ display: 'flex', gap: 6 }}>
                    {isSaved ? (
                      <button className="act-btn danger" onClick={() => removeOffline(n.id)}>Kasadan Sil</button>
                    ) : (
                      <button className="act-btn ok" disabled={busyId === n.id || !online} onClick={() => saveOffline(n)}>
                        {busyId === n.id ? 'İndiriliyor...' : '📥 Çevrimdışı Kaydet'}
                      </button>
                    )}
                    <button className="act-btn" onClick={() => openNote(n)}>
                      {isSaved ? 'Çevrimdışı Aç' : 'Aç'}
                    </button>
                  </div>
                )}
              </div>
            </div>
          );
        })
      )}

      {preview && (
        <div className="modal-backdrop" onClick={() => { URL.revokeObjectURL(preview.url); setPreview(null); }}>
          <div className="modal-sheet" onClick={(e) => e.stopPropagation()}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 }}>
              <strong style={{ fontSize: 14 }}>{preview.title}</strong>
              <button className="icon-btn" onClick={() => { URL.revokeObjectURL(preview.url); setPreview(null); }}>✕</button>
            </div>
            {preview.type === 'image' ? (
              <div className="modal-scroll">
                <img src={preview.url} alt="" style={{ width: '100%', borderRadius: 12 }} />
              </div>
            ) : (
              <div style={{ padding: '12px 0' }}>
                <iframe src={preview.url} title={preview.title} style={{ width: '100%', height: '55dvh', border: '1px solid var(--border)', borderRadius: 12, background: '#fff' }} />
                <a href={preview.url} download={preview.filename} className="primary-btn" style={{ display: 'block', textAlign: 'center', marginTop: 10, textDecoration: 'none' }}>
                  Cihazda Aç / İndir
                </a>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
