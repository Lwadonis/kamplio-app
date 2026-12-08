import React, { useEffect, useState, useCallback, useRef } from 'react';
import { apiReq, compressImageFile } from '../api';
import { cacheGet, cacheSet, outboxAdd } from '../db';
import CachedImg from './CachedImg';

function initials(n) { return (n || '?').trim().slice(0, 2).toUpperCase(); }

export default function ChatTab({ me, online, syncTick, onQueueChange, onUnreadChange }) {
  const [chats, setChats] = useState([]);
  const [searchQ, setSearchQ] = useState('');
  const [searchRes, setSearchRes] = useState([]);
  const [partner, setPartner] = useState(null);
  const [messages, setMessages] = useState([]);
  const [draft, setDraft] = useState('');
  const [photo, setPhoto] = useState('');
  const bottomRef = useRef(null);

  const loadChats = useCallback(async () => {
    const cached = await cacheGet('chats_list');
    if (cached) {
      setChats(cached);
      onUnreadChange(cached.reduce((s, c) => s + (c.unread || 0), 0));
    }
    if (!navigator.onLine) return;
    try {
      const res = await apiReq('/chats');
      const list = res.chats || [];
      setChats(list);
      await cacheSet('chats_list', list);
      onUnreadChange(list.reduce((s, c) => s + (c.unread || 0), 0));
    } catch {}
  }, [onUnreadChange]);

  const loadThread = useCallback(async (p) => {
    if (!p) return;
    const key = 'chat_' + p.id;
    const cached = await cacheGet(key);
    if (cached) setMessages(cached);
    if (!navigator.onLine) return;
    try {
      const res = await apiReq(`/chats/${p.id}`);
      const msgs = res.messages || [];
      setMessages(msgs);
      await cacheSet(key, msgs);
      loadChats();
    } catch {}
  }, [loadChats]);

  useEffect(() => { loadChats(); }, [loadChats, syncTick]);

  useEffect(() => {
    if (!partner) return;
    loadThread(partner);
    const t = setInterval(() => {
      if (navigator.onLine) loadThread(partner);
    }, 5000);
    return () => clearInterval(t);
  }, [partner, loadThread, syncTick]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages.length, partner]);

  async function runSearch(e) {
    e.preventDefault();
    if (!navigator.onLine) return;
    try {
      const res = await apiReq(`/users/search?q=${encodeURIComponent(searchQ.trim())}`);
      setSearchRes(res.users || []);
    } catch {}
  }

  async function pickPhoto(e) {
    const f = e.target.files?.[0];
    e.target.value = '';
    if (!f) return;
    try { setPhoto(await compressImageFile(f, 960, 0.75)); } catch (err) { alert(err.message); }
  }

  async function sendMsg(e) {
    e.preventDefault();
    if (!partner) return;
    const txt = draft.trim();
    const img = photo;
    if (!txt && !img) return;
    setDraft('');
    setPhoto('');

    const key = 'chat_' + partner.id;
    if (!navigator.onLine) {
      const temp = {
        id: -Date.now(),
        sender_id: me?.id,
        receiver_id: partner.id,
        message: txt,
        media_url: img,
        created_at: '🕒 Kuyrukta'
      };
      const next = [...messages, temp];
      setMessages(next);
      await cacheSet(key, next);
      await outboxAdd({ path: `/chats/${partner.id}`, method: 'POST', body: { message: txt, image_data: img } });
      onQueueChange();
      return;
    }

    try {
      const res = await apiReq(`/chats/${partner.id}`, {
        method: 'POST',
        body: JSON.stringify({ message: txt, image_data: img })
      });
      const next = [...messages, res.message];
      setMessages(next);
      await cacheSet(key, next);
      loadChats();
    } catch (err) {
      alert(err.message);
      setDraft(txt);
      setPhoto(img);
    }
  }

  if (partner) {
    return (
      <div className="chat-thread">
        <div className="card" style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '9px 12px', marginBottom: 8 }}>
          <button className="icon-btn" onClick={() => setPartner(null)}>←</button>
          <div className="avatar" style={{ background: partner.color || '#6366f1', width: 34, height: 34 }}>
            {partner.avatar_url ? <CachedImg src={partner.avatar_url} /> : initials(partner.fullname || partner.username)}
          </div>
          <div style={{ flex: 1, minWidth: 0 }}>
            <div style={{ fontWeight: 700, fontSize: 14 }}>{partner.fullname || partner.username}</div>
            <div style={{ fontSize: 11, color: 'var(--muted)' }}>@{partner.username} {online ? '• Şifreli' : '• Çevrimdışı'}</div>
          </div>
        </div>

        <div className="chat-msgs">
          {messages.length === 0 && (
            <div style={{ textAlign: 'center', color: 'var(--muted)', fontSize: 13, marginTop: 20 }}>
              İlk mesajı göndererek sohbeti başlat.
            </div>
          )}
          {messages.map((m) => {
            const mine = m.sender_id === me?.id;
            return (
              <div key={m.id} className={`msg-bubble ${mine ? 'msg-me' : 'msg-other'}`}>
                {m.media_url && <CachedImg src={m.media_url} className="post-media" style={{ marginBottom: 6, maxHeight: 240 }} />}
                {m.message && <div>{m.message}</div>}
                <div className="msg-time">{m.created_at}</div>
              </div>
            );
          })}
          <div ref={bottomRef} />
        </div>

        {photo && (
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '6px 0' }}>
            <img src={photo} alt="" style={{ height: 48, borderRadius: 8 }} />
            <button className="act-btn danger" onClick={() => setPhoto('')}>Kaldır</button>
          </div>
        )}

        <form onSubmit={sendMsg} style={{ display: 'flex', gap: 6, paddingTop: 6 }}>
          <label className="icon-btn" style={{ display: 'flex', alignItems: 'center', cursor: 'pointer' }}>
            📷
            <input type="file" accept="image/*" style={{ display: 'none' }} onChange={pickPhoto} />
          </label>
          <input
            className="input"
            placeholder={online ? 'Mesaj yaz...' : 'Çevrimdışı mesaj (kuyruğa alınır)...'}
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
          />
          <button className="primary-btn" type="submit">➤</button>
        </form>
      </div>
    );
  }

  return (
    <div>
      <form onSubmit={runSearch} style={{ display: 'flex', gap: 8, marginBottom: 10 }}>
        <input
          className="input"
          placeholder="Kullanıcı ara ve sohbet başlat..."
          value={searchQ}
          onChange={(e) => setSearchQ(e.target.value)}
        />
        <button className="primary-btn" type="submit" disabled={!online}>Ara</button>
      </form>

      {searchRes.length > 0 && (
        <div className="card">
          <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 8 }}>
            <strong style={{ fontSize: 13 }}>Arama Sonuçları</strong>
            <button className="act-btn" onClick={() => setSearchRes([])}>Kapat</button>
          </div>
          {searchRes.map((u) => (
            <div key={u.id} className="chat-list-item" onClick={() => { setPartner(u); setSearchRes([]); }}>
              <div className="avatar" style={{ background: u.color || '#6366f1' }}>
                {u.avatar_url ? <CachedImg src={u.avatar_url} /> : initials(u.fullname || u.username)}
              </div>
              <div>
                <div style={{ fontWeight: 700, fontSize: 14 }}>{u.fullname || u.username}</div>
                <div style={{ fontSize: 12, color: 'var(--muted)' }}>@{u.username}</div>
              </div>
            </div>
          ))}
        </div>
      )}

      {chats.length === 0 ? (
        <div className="card" style={{ textAlign: 'center', color: 'var(--muted)' }}>
          Henüz sohbet yok. Yukarıdan arkadaşını arayıp mesaj atabilirsin.
        </div>
      ) : (
        chats.map((c) => (
          <div key={c.partner.id} className="chat-list-item" onClick={() => setPartner(c.partner)}>
            <div className="avatar" style={{ background: c.partner.color || '#6366f1' }}>
              {c.partner.avatar_url ? <CachedImg src={c.partner.avatar_url} /> : initials(c.partner.fullname || c.partner.username)}
            </div>
            <div style={{ flex: 1, minWidth: 0 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <strong style={{ fontSize: 14 }}>{c.partner.fullname || c.partner.username}</strong>
                <span style={{ fontSize: 11, color: 'var(--muted)' }}>{c.last_time}</span>
              </div>
              <div style={{ fontSize: 12.5, color: 'var(--muted)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                {c.last_message || '...'}
              </div>
            </div>
            {c.unread > 0 && <span className="badge-pill" style={{ background: '#ef4444', color: '#fff' }}>{c.unread}</span>}
          </div>
        ))
      )}
    </div>
  );
}
