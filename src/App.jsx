import React, { useEffect, useState, useCallback } from 'react';
import { apiReq, getToken, setToken, compressImageFile } from './api';
import { cacheGet, cacheSet, cacheClearAll, outboxAdd, outboxAll, outboxDelete } from './db';
import CachedImg from './components/CachedImg';
import ChatTab from './components/ChatTab';
import NotesTab from './components/NotesTab';
import ToolsTab from './components/ToolsTab';
import ChessTab from './components/ChessTab';

function initials(name) {
  return (name || '?').trim().slice(0, 2).toUpperCase();
}

export default function App() {
  const [token, setTok] = useState(() => getToken());
  const [me, setMe] = useState(() => {
    try { return JSON.parse(localStorage.getItem('kmp_user') || 'null'); } catch { return null; }
  });
  const [mode, setMode] = useState(() => {
    try { return localStorage.getItem('kmp_mode') || 'akademik'; } catch { return 'akademik'; }
  });
  const [tab, setTab] = useState('feed');
  const [feedSub, setFeedSub] = useState('posts');
  const [online, setOnline] = useState(() => navigator.onLine);
  const [pendingCount, setPendingCount] = useState(0);
  const [unreadChats, setUnreadChats] = useState(0);
  const [syncTick, setSyncTick] = useState(0);

  // Login
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [loginErr, setLoginErr] = useState('');
  const [loginBusy, setLoginBusy] = useState(false);

  // Feed & Communities
  const [posts, setPosts] = useState([]);
  const [stories, setStories] = useState([]);
  const [communities, setCommunities] = useState([]);
  const [cat, setCat] = useState('all');
  const [composer, setComposer] = useState('');
  const [postPhoto, setPostPhoto] = useState('');
  const [postCat, setPostCat] = useState('akademik');
  const [posting, setPosting] = useState(false);

  // Profile
  const [profileData, setProfileData] = useState(null);
  const [profileTarget, setProfileTarget] = useState('');

  // Comments modal
  const [activePost, setActivePost] = useState(null);
  const [comments, setComments] = useState([]);
  const [commentText, setCommentText] = useState('');
  const [syncing, setSyncing] = useState(false);

  const switchMode = (m) => {
    setMode(m);
    try { localStorage.setItem('kmp_mode', m); } catch {}
  };

  const handleLogout = useCallback(async () => {
    setToken('');
    setTok('');
    setMe(null);
    try { localStorage.removeItem('kmp_user'); } catch {}
    await cacheClearAll();
  }, []);

  const refreshPending = useCallback(async () => {
    const items = await outboxAll();
    setPendingCount(items.length);
  }, []);

  const flushOutbox = useCallback(async () => {
    if (!navigator.onLine || !getToken()) return;
    const items = await outboxAll();
    for (const item of items) {
      try {
        const method = item.method || 'POST';
        const opts = { method };
        if (method !== 'GET' && method !== 'DELETE') {
          opts.body = JSON.stringify(item.body || {});
        }
        await apiReq(item.path, opts);
        await outboxDelete(item.id);
      } catch (e) {
        if (e.status === 401) break;
      }
    }
    await refreshPending();
  }, [refreshPending]);

  const loadFeed = useCallback(async (selectedCat = cat) => {
    const key = 'feed_' + selectedCat;
    const cached = await cacheGet(key);
    if (cached) {
      setPosts(cached.posts || []);
      setStories(cached.stories || []);
    }
    if (!navigator.onLine) return;
    try {
      const res = await apiReq(`/feed?cat=${encodeURIComponent(selectedCat)}`);
      setPosts(res.posts || []);
      setStories(res.stories || []);
      await cacheSet(key, { posts: res.posts || [], stories: res.stories || [] });
    } catch (e) {
      if (e.status === 401) handleLogout();
    }
  }, [cat, handleLogout]);

  const loadCommunities = useCallback(async () => {
    const cached = await cacheGet('communities');
    if (cached) setCommunities(cached);
    if (!navigator.onLine) return;
    try {
      const res = await apiReq('/communities');
      setCommunities(res.communities || []);
      await cacheSet('communities', res.communities || []);
    } catch (e) {
      if (e.status === 401) handleLogout();
    }
  }, [handleLogout]);

  const loadProfile = useCallback(async (uname) => {
    const target = uname || (me && me.username) || '';
    if (!target) return;
    setProfileTarget(target);
    const key = 'profile_' + target.toLowerCase();
    const cached = await cacheGet(key);
    if (cached) setProfileData(cached);
    if (!navigator.onLine) return;
    try {
      const res = await apiReq(`/profile/${encodeURIComponent(target)}`);
      setProfileData(res);
      await cacheSet(key, res);
    } catch (e) {
      if (e.status === 401) handleLogout();
    }
  }, [me, handleLogout]);

  const syncAll = useCallback(async () => {
    if (!getToken()) return;
    setSyncing(true);
    try {
      await flushOutbox();
      if (navigator.onLine) {
        const meRes = await apiReq('/auth/me').catch(() => null);
        if (meRes && meRes.user) {
          setMe(meRes.user);
          setUnreadChats(meRes.unread_messages || 0);
          try { localStorage.setItem('kmp_user', JSON.stringify(meRes.user)); } catch {}
        }
      }
      await Promise.all([
        loadFeed(cat),
        loadCommunities(),
        loadProfile(profileTarget || (me && me.username))
      ]);
      setSyncTick((t) => t + 1);
    } finally {
      setSyncing(false);
    }
  }, [flushOutbox, loadFeed, loadCommunities, loadProfile, cat, profileTarget, me]);

  useEffect(() => {
    const onUp = () => { setOnline(true); syncAll(); };
    const onDown = () => setOnline(false);
    window.addEventListener('online', onUp);
    window.addEventListener('offline', onDown);
    return () => {
      window.removeEventListener('online', onUp);
      window.removeEventListener('offline', onDown);
    };
  }, [syncAll]);

  useEffect(() => {
    if (!token) return;
    refreshPending();
    loadFeed('all');
    loadCommunities();
    if (me && me.username) loadProfile(me.username);
  }, [token]);

  async function submitLogin(e) {
    e.preventDefault();
    setLoginErr('');
    setLoginBusy(true);
    try {
      const res = await apiReq('/auth/login', {
        method: 'POST',
        body: JSON.stringify({ username, password })
      });
      setToken(res.token);
      setTok(res.token);
      setMe(res.user);
      try { localStorage.setItem('kmp_user', JSON.stringify(res.user)); } catch {}
      setPassword('');
    } catch (err) {
      setLoginErr(err.message || 'Giriş yapılamadı.');
    } finally {
      setLoginBusy(false);
    }
  }

  async function pickPostPhoto(e) {
    const f = e.target.files?.[0];
    e.target.value = '';
    if (!f) return;
    try { setPostPhoto(await compressImageFile(f, 1080, 0.78)); } catch (err) { alert(err.message); }
  }

  async function handleCreatePost(e) {
    e.preventDefault();
    const content = composer.trim();
    const img = postPhoto;
    if (!content && !img) return;
    setPosting(true);
    setComposer('');
    setPostPhoto('');

    if (!navigator.onLine) {
      const tempPost = {
        id: -Date.now(),
        user_id: me?.id || 0,
        username: me?.username || 'sen',
        fullname: me?.fullname || 'Sen',
        color: me?.color || '#6366f1',
        avatar_url: me?.avatar_url || '',
        category: postCat,
        content,
        likes: 0,
        liked_by_me: false,
        comment_count: 0,
        created_at: '🕒 Çevrimdışı kuyrukta',
        media_url: img
      };
      const updated = [tempPost, ...posts];
      setPosts(updated);
      await cacheSet('feed_' + cat, { posts: updated, stories });
      await outboxAdd({ path: '/posts/create', method: 'POST', body: { content, category: postCat, image_data: img } });
      await refreshPending();
      setPosting(false);
      return;
    }

    try {
      const res = await apiReq('/posts/create', {
        method: 'POST',
        body: JSON.stringify({ content, category: postCat, image_data: img })
      });
      const updated = [res.post, ...posts];
      setPosts(updated);
      await cacheSet('feed_' + cat, { posts: updated, stories });
    } catch (err) {
      alert(err.message);
      setComposer(content);
      setPostPhoto(img);
    } finally {
      setPosting(false);
    }
  }

  async function toggleLike(post) {
    if (post.id < 0) return;
    const optimistic = posts.map((p) =>
      p.id === post.id
        ? { ...p, liked_by_me: !p.liked_by_me, likes: Math.max(0, p.likes + (p.liked_by_me ? -1 : 1)) }
        : p
    );
    setPosts(optimistic);
    cacheSet('feed_' + cat, { posts: optimistic, stories });

    if (!navigator.onLine) {
      await outboxAdd({ path: `/posts/${post.id}/like`, method: 'POST', body: {} });
      await refreshPending();
      return;
    }
    try {
      const res = await apiReq(`/posts/${post.id}/like`, { method: 'POST' });
      setPosts((cur) => cur.map((p) => (p.id === post.id ? { ...p, liked_by_me: res.liked, likes: res.likes } : p)));
    } catch {}
  }

  async function openComments(post) {
    setActivePost(post);
    setComments([]);
    const key = 'comments_' + post.id;
    const cached = await cacheGet(key);
    if (cached) setComments(cached);
    if (!navigator.onLine || post.id < 0) return;
    try {
      const res = await apiReq(`/posts/${post.id}/comments`);
      setComments(res.comments || []);
      await cacheSet(key, res.comments || []);
    } catch {}
  }

  async function submitComment(e) {
    e.preventDefault();
    if (!activePost || !commentText.trim()) return;
    const txt = commentText.trim();
    setCommentText('');
    if (!navigator.onLine) {
      const fake = { id: -Date.now(), username: me?.username || 'sen', fullname: me?.fullname || 'Sen', content: txt, created_at: '🕒 Kuyrukta' };
      setComments((c) => [...c, fake]);
      await outboxAdd({ path: `/posts/${activePost.id}/comments`, method: 'POST', body: { content: txt } });
      await refreshPending();
      return;
    }
    try {
      const res = await apiReq(`/posts/${activePost.id}/comments`, {
        method: 'POST',
        body: JSON.stringify({ content: txt })
      });
      setComments((c) => [...c, res.comment]);
      setPosts((cur) => cur.map((p) => (p.id === activePost.id ? { ...p, comment_count: (p.comment_count || 0) + 1 } : p)));
    } catch (err) { alert(err.message); }
  }

  async function toggleFollow(uid) {
    if (!navigator.onLine) return alert('Takip işlemi için internet gerekir.');
    try {
      const res = await apiReq(`/users/${uid}/follow`, { method: 'POST' });
      setProfileData((prev) =>
        prev
          ? {
              ...prev,
              is_following: res.following,
              stats: { ...prev.stats, followers: Math.max(0, (prev.stats.followers || 0) + (res.following ? 1 : -1)) }
            }
          : prev
      );
    } catch {}
  }

  if (!token) {
    return (
      <div className="login-wrap">
        <form className="login-box" onSubmit={submitLogin}>
          <div className="brand" style={{ fontSize: 26, marginBottom: 6 }}>Kamplio</div>
          <div style={{ color: 'var(--muted)', fontSize: 13, marginBottom: 18 }}>
            Mevcut hesabınla giriş yap — akış, sohbetler, not kasası, araçlar ve satranç çevrimdışı için cihazında tutulur.
          </div>
          <div style={{ marginBottom: 10 }}>
            <input className="input" placeholder="Kullanıcı adı veya e-posta" value={username} onChange={(e) => setUsername(e.target.value)} autoCapitalize="none" required />
          </div>
          <div style={{ marginBottom: 14 }}>
            <input className="input" type="password" placeholder="Şifre" value={password} onChange={(e) => setPassword(e.target.value)} required />
          </div>
          {loginErr && <div style={{ color: 'var(--danger)', fontSize: 13, marginBottom: 12 }}>{loginErr}</div>}
          <button className="primary-btn" style={{ width: '100%' }} disabled={loginBusy}>
            {loginBusy ? 'Giriş yapılıyor...' : 'Giriş Yap'}
          </button>
        </form>
      </div>
    );
  }

  return (
    <div className="app-shell">
      {!online && (
        <div className="offline-banner">
          Çevrimdışı mod aktif{pendingCount > 0 ? ` • ${pendingCount} işlem bağlantı bekliyor` : ' • Kasa, Araçlar & Satranç hazır'}
        </div>
      )}

      <header className="topbar">
        <div className="brand" onClick={() => setTab('feed')} style={{ cursor: 'pointer' }}>Kamplio</div>
        <div className="mode-switch">
          <button className={`mode-btn ${mode === 'akademik' ? 'active' : ''}`} onClick={() => switchMode('akademik')}>Akademik</button>
          <button className={`mode-btn ${mode === 'sosyal' ? 'active' : ''}`} onClick={() => switchMode('sosyal')}>Sosyal</button>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
          <button className="icon-btn" onClick={syncAll} disabled={syncing || !online}>{syncing ? '...' : '↻'}</button>
          <div
            className="avatar"
            style={{ width: 32, height: 32, cursor: 'pointer', background: me?.color || '#6366f1', border: tab === 'profile' ? '2px solid #818cf8' : 'none' }}
            onClick={() => { setTab('profile'); loadProfile(me?.username); }}
          >
            {me?.avatar_url ? <CachedImg src={me.avatar_url} /> : initials(me?.fullname || me?.username)}
          </div>
        </div>
      </header>

      {/* AKIS + TOPLULUKLAR */}
      <main className="container" style={{ display: tab === 'feed' ? 'block' : 'none' }}>
        <div className="chips">
          <button className={`chip ${feedSub === 'posts' ? 'active' : ''}`} onClick={() => setFeedSub('posts')}>📰 Akış</button>
          <button className={`chip ${feedSub === 'communities' ? 'active' : ''}`} onClick={() => setFeedSub('communities')}>🏛️ Topluluklar</button>
        </div>

        {feedSub === 'communities' ? (
          communities.length === 0 ? (
            <div className="card" style={{ textAlign: 'center', color: 'var(--muted)' }}>Kayıtlı topluluk bulunamadı.</div>
          ) : (
            communities.map((cm) => (
              <div className="card" key={cm.id}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                  <div style={{ fontWeight: 800, fontSize: 15 }}>{cm.name}</div>
                  <span className="badge-pill">{cm.points || 0} puan</span>
                </div>
                <div style={{ fontSize: 12, color: 'var(--muted)', margin: '4px 0 8px' }}>
                  {[cm.university, cm.category || cm.kind].filter(Boolean).join(' • ')}
                </div>
                {cm.description && <div style={{ fontSize: 13.5, lineHeight: 1.45 }}>{cm.description}</div>}
                {cm.pinned_notice && (
                  <div style={{ marginTop: 8, padding: 8, borderRadius: 10, background: 'var(--bg)', fontSize: 12, color: '#93c5fd' }}>
                    📌 {cm.pinned_notice}
                  </div>
                )}
              </div>
            ))
          )
        ) : (
          <>
            {mode === 'sosyal' && stories.length > 0 && (
              <div className="stories-row">
                {stories.map((s) => (
                  <div key={s.id} className="story-item" onClick={() => { setTab('profile'); loadProfile(s.username); }}>
                    <div className="story-ring">
                      <div className="story-inner" style={{ background: s.color || '#6366f1' }}>
                        {s.avatar_url ? <CachedImg src={s.avatar_url} /> : initials(s.fullname || s.username)}
                      </div>
                    </div>
                    <div style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{s.username}</div>
                  </div>
                ))}
              </div>
            )}

            <form className="card" onSubmit={handleCreatePost}>
              <textarea
                className="textarea"
                placeholder={mode === 'akademik' ? 'Ders, sınav veya not hakkında paylaş...' : 'Kampüste neler oluyor?'}
                value={composer}
                onChange={(e) => setComposer(e.target.value)}
              />
              {postPhoto && (
                <div style={{ marginTop: 8, position: 'relative' }}>
                  <img src={postPhoto} alt="" className="post-media" style={{ maxHeight: 200, marginBottom: 4 }} />
                  <button type="button" className="act-btn danger" onClick={() => setPostPhoto('')}>Fotoğrafı Kaldır</button>
                </div>
              )}
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: 10, gap: 6 }}>
                <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
                  <label className="icon-btn" style={{ cursor: 'pointer' }}>
                    📷 Fotoğraf
                    <input type="file" accept="image/*" style={{ display: 'none' }} onChange={pickPostPhoto} />
                  </label>
                  <select className="select" style={{ width: 'auto', padding: '7px 8px', fontSize: 12.5 }} value={postCat} onChange={(e) => setPostCat(e.target.value)}>
                    <option value="akademik">Akademik</option>
                    <option value="genel">Genel</option>
                    <option value="soru">Soru</option>
                    <option value="etkinlik">Etkinlik</option>
                  </select>
                </div>
                <button className="primary-btn" disabled={posting || (!composer.trim() && !postPhoto)}>
                  {posting ? '...' : online ? 'Paylaş' : 'Kuyruğa Al'}
                </button>
              </div>
            </form>

            <div className="chips">
              {['all', 'akademik', 'genel', 'soru', 'etkinlik'].map((c) => (
                <button key={c} className={`chip ${cat === c ? 'active' : ''}`} onClick={() => { setCat(c); loadFeed(c); }}>
                  {c === 'all' ? 'Tümü' : c.toUpperCase()}
                </button>
              ))}
            </div>

            {posts.length === 0 ? (
              <div className="card" style={{ textAlign: 'center', color: 'var(--muted)' }}>Henüz gönderi yok.</div>
            ) : (
              posts.map((p) => (
                <article className="card" key={p.id}>
                  <div className="post-head" onClick={() => { setTab('profile'); loadProfile(p.username); }}>
                    <div className="avatar" style={{ background: p.color || '#6366f1' }}>
                      {p.avatar_url ? <CachedImg src={p.avatar_url} /> : initials(p.fullname || p.username)}
                    </div>
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div className="post-author">
                        <span>{p.fullname || p.username}</span>
                        {p.is_verified && <span style={{ color: '#60a5fa' }}>✓</span>}
                        <span className="badge-pill">{p.category}</span>
                      </div>
                      <div className="post-meta">@{p.username} • {p.created_at}</div>
                    </div>
                  </div>
                  {p.content && <div className="post-content">{p.content}</div>}
                  {p.media_url && <CachedImg src={p.media_url} className="post-media" />}
                  <div className="post-actions">
                    <button className={`act-btn ${p.liked_by_me ? 'liked' : ''}`} onClick={() => toggleLike(p)}>
                      {p.liked_by_me ? '♥' : '♡'} {p.likes}
                    </button>
                    <button className="act-btn" onClick={() => openComments(p)}>💬 {p.comment_count || 0}</button>
                  </div>
                </article>
              ))
            )}
          </>
        )}
      </main>

      {/* SOHBET */}
      <main className="container" style={{ display: tab === 'chat' ? 'block' : 'none' }}>
        <ChatTab me={me} online={online} syncTick={syncTick} onQueueChange={refreshPending} onUnreadChange={setUnreadChats} />
      </main>

      {/* NOT KASASI */}
      <main className="container" style={{ display: tab === 'notes' ? 'block' : 'none' }}>
        <NotesTab online={online} syncTick={syncTick} />
      </main>

      {/* AKADEMIK ARACLAR */}
      <main className="container" style={{ display: tab === 'tools' ? 'block' : 'none' }}>
        <ToolsTab online={online} syncTick={syncTick} onQueueChange={refreshPending} />
      </main>

      {/* CEVRIMDISI SATRANC */}
      <main className="container" style={{ display: tab === 'chess' ? 'block' : 'none' }}>
        <ChessTab />
      </main>

      {/* PROFIL */}
      <main className="container" style={{ display: tab === 'profile' ? 'block' : 'none' }}>
        {profileData && profileData.user ? (
          <>
            <div className="card">
              <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                <div className="avatar" style={{ width: 56, height: 56, fontSize: 19, background: profileData.user.color || '#6366f1' }}>
                  {profileData.user.avatar_url ? <CachedImg src={profileData.user.avatar_url} /> : initials(profileData.user.fullname || profileData.user.username)}
                </div>
                <div style={{ flex: 1 }}>
                  <div style={{ fontWeight: 800, fontSize: 17 }}>{profileData.user.fullname || profileData.user.username}</div>
                  <div style={{ fontSize: 13, color: 'var(--muted)' }}>@{profileData.user.username}</div>
                  <div style={{ fontSize: 12, color: '#a5b4fc', marginTop: 2 }}>
                    {[profileData.user.university, profileData.user.department].filter(Boolean).join(' • ')}
                  </div>
                </div>
              </div>
              {profileData.user.bio && <div style={{ marginTop: 10, fontSize: 14 }}>{profileData.user.bio}</div>}
              <div className="stat-grid">
                <div className="stat-box"><div style={{ fontWeight: 800 }}>{profileData.stats?.posts || 0}</div><div style={{ fontSize: 11, color: 'var(--muted)' }}>Gönderi</div></div>
                <div className="stat-box"><div style={{ fontWeight: 800 }}>{profileData.stats?.followers || 0}</div><div style={{ fontSize: 11, color: 'var(--muted)' }}>Takipçi</div></div>
                <div className="stat-box"><div style={{ fontWeight: 800 }}>{profileData.stats?.following || 0}</div><div style={{ fontSize: 11, color: 'var(--muted)' }}>Takip</div></div>
              </div>
              <div style={{ display: 'flex', gap: 8, marginTop: 12 }}>
                {profileData.is_me ? (
                  <button className="act-btn danger" style={{ width: '100%' }} onClick={handleLogout}>Çıkış Yap</button>
                ) : (
                  <>
                    <button className="primary-btn" style={{ flex: 1 }} onClick={() => toggleFollow(profileData.user.id)}>
                      {profileData.is_following ? 'Takipten Çık' : 'Takip Et'}
                    </button>
                    <button className="act-btn" onClick={() => loadProfile(me?.username)}>Kendi Profilim</button>
                  </>
                )}
              </div>
            </div>
            {(profileData.posts || []).map((p) => (
              <div className="card" key={p.id}>
                <div className="post-meta" style={{ marginBottom: 6 }}>{p.created_at} • {p.category}</div>
                {p.content && <div className="post-content">{p.content}</div>}
                {p.media_url && <CachedImg src={p.media_url} className="post-media" />}
              </div>
            ))}
          </>
        ) : (
          <div className="card" style={{ textAlign: 'center', color: 'var(--muted)' }}>Profil yükleniyor...</div>
        )}
      </main>

      {/* YORUMLAR */}
      {activePost && (
        <div className="modal-backdrop" onClick={() => setActivePost(null)}>
          <div className="modal-sheet" onClick={(e) => e.stopPropagation()}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <strong>Yorumlar</strong>
              <button className="icon-btn" onClick={() => setActivePost(null)}>✕</button>
            </div>
            <div className="modal-scroll">
              {comments.length === 0 ? (
                <div style={{ color: 'var(--muted)', fontSize: 13, padding: '16px 0', textAlign: 'center' }}>Henüz yorum yok.</div>
              ) : (
                comments.map((cm) => (
                  <div key={cm.id} style={{ padding: '8px 0', borderBottom: '1px solid var(--border)' }}>
                    <div style={{ fontSize: 12, fontWeight: 700 }}>
                      {cm.fullname || cm.username} <span style={{ color: 'var(--muted)', fontWeight: 400 }}>• {cm.created_at}</span>
                    </div>
                    <div style={{ fontSize: 13.5, marginTop: 3 }}>{cm.content}</div>
                  </div>
                ))
              )}
            </div>
            <form style={{ display: 'flex', gap: 8 }} onSubmit={submitComment}>
              <input className="input" placeholder="Yorum yaz..." value={commentText} onChange={(e) => setCommentText(e.target.value)} />
              <button className="primary-btn" type="submit">Gönder</button>
            </form>
          </div>
        </div>
      )}

      {/* ALT BAR (5 SEKME) */}
      <nav className="bottom-nav">
        <button className={`nav-btn ${tab === 'feed' ? 'active' : ''}`} onClick={() => setTab('feed')}>
          <span className="nav-ico">🏠</span><span>Akış</span>
        </button>
        <button className={`nav-btn ${tab === 'chat' ? 'active' : ''}`} onClick={() => setTab('chat')}>
          <span className="nav-ico">💬</span><span>Sohbet</span>
          {unreadChats > 0 && <span className="nav-badge">{unreadChats}</span>}
        </button>
        <button className={`nav-btn ${tab === 'notes' ? 'active' : ''}`} onClick={() => setTab('notes')}>
          <span className="nav-ico">📚</span><span>Notlar</span>
        </button>
        <button className={`nav-btn ${tab === 'tools' ? 'active' : ''}`} onClick={() => setTab('tools')}>
          <span className="nav-ico">🎓</span><span>Araçlar</span>
        </button>
        <button className={`nav-btn ${tab === 'chess' ? 'active' : ''}`} onClick={() => setTab('chess')}>
          <span className="nav-ico">♟️</span><span>Satranç</span>
        </button>
      </nav>
    </div>
  );
}
