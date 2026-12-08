import React, { useEffect, useState, useCallback } from 'react';
import { apiReq } from '../api';
import { cacheGet, cacheSet, outboxAdd } from '../db';

const GRADE_PTS = { AA: 4.0, BA: 3.5, BB: 3.0, CB: 2.5, CC: 2.0, DC: 1.5, DD: 1.0, FD: 0.5, FF: 0.0 };
const DAYS = ['Pazartesi', 'Salı', 'Çarşamba', 'Perşembe', 'Cuma', 'Cumartesi'];

function daysLeftText(dateStr) {
  if (!dateStr) return '';
  const target = new Date(dateStr + 'T00:00:00');
  if (isNaN(target.getTime())) return dateStr;
  const now = new Date();
  now.setHours(0, 0, 0, 0);
  const diff = Math.round((target - now) / 86400000);
  if (diff < 0) return `${Math.abs(diff)} gün geçti`;
  if (diff === 0) return 'Bugün!';
  return `${diff} gün kaldı`;
}

export default function ToolsTab({ online, syncTick, onQueueChange }) {
  const [sub, setSub] = useState('gpa');
  const [data, setData] = useState({ gpa: [], schedule: [], exams: [] });

  // GPA form
  const [gName, setGName] = useState('');
  const [gCred, setGCred] = useState('3');
  const [gGrade, setGGrade] = useState('AA');
  const [gMaxAbs, setGMaxAbs] = useState('4');

  // Schedule form
  const [sDay, setSDay] = useState('0');
  const [sTime, setSTime] = useState('09:00');
  const [sCourse, setSCourse] = useState('');
  const [sRoom, setSRoom] = useState('');

  // Exam form
  const [eTitle, setETitle] = useState('');
  const [eDate, setEDate] = useState('');

  // Pomodoro (100% offline)
  const [pPreset, setPPreset] = useState(25);
  const [pSec, setPSec] = useState(25 * 60);
  const [pRun, setPRun] = useState(false);
  const [pStats, setPStats] = useState(() => {
    try { return JSON.parse(localStorage.getItem('kmp_pomo_stats') || '{"sessions":0,"minutes":0}'); }
    catch { return { sessions: 0, minutes: 0 }; }
  });

  const persist = async (next) => {
    setData(next);
    await cacheSet('tools_data', next);
  };

  const loadTools = useCallback(async () => {
    const cached = await cacheGet('tools_data');
    if (cached) setData(cached);
    if (!navigator.onLine) return;
    try {
      const res = await apiReq('/tools');
      const next = { gpa: res.gpa || [], schedule: res.schedule || [], exams: res.exams || [] };
      setData(next);
      await cacheSet('tools_data', next);
    } catch {}
  }, []);

  useEffect(() => { loadTools(); }, [loadTools, syncTick]);

  useEffect(() => {
    if (!pRun) return;
    const t = setInterval(() => {
      setPSec((s) => {
        if (s <= 1) {
          setPRun(false);
          setPStats((st) => {
            const up = { sessions: st.sessions + 1, minutes: st.minutes + pPreset };
            try { localStorage.setItem('kmp_pomo_stats', JSON.stringify(up)); } catch {}
            return up;
          });
          return pPreset * 60;
        }
        return s - 1;
      });
    }, 1000);
    return () => clearInterval(t);
  }, [pRun, pPreset]);

  const totalCred = data.gpa.reduce((s, x) => s + (Number(x.credits) || 0), 0);
  const totalPts = data.gpa.reduce((s, x) => s + (Number(x.credits) || 0) * (GRADE_PTS[x.grade] ?? 0), 0);
  const gpaVal = totalCred > 0 ? (totalPts / totalCred).toFixed(2) : '0.00';

  async function addGpa(e) {
    e.preventDefault();
    if (!gName.trim()) return;
    const body = { name: gName.trim(), credits: Number(gCred) || 3, grade: gGrade, absences: 0, max_absences: Number(gMaxAbs) || 4 };
    setGName('');
    if (!navigator.onLine) {
      const temp = { id: -Date.now(), ...body };
      await persist({ ...data, gpa: [temp, ...data.gpa] });
      await outboxAdd({ path: '/tools/gpa', method: 'POST', body });
      onQueueChange();
      return;
    }
    try {
      const res = await apiReq('/tools/gpa', { method: 'POST', body: JSON.stringify(body) });
      await persist({ ...data, gpa: [res.item, ...data.gpa] });
    } catch (err) { alert(err.message); }
  }

  async function changeAbs(item, delta) {
    const nextGpa = data.gpa.map((x) => x.id === item.id ? { ...x, absences: Math.max(0, (x.absences || 0) + delta) } : x);
    await persist({ ...data, gpa: nextGpa });
    if (item.id < 0) return;
    if (!navigator.onLine) {
      await outboxAdd({ path: `/tools/gpa/${item.id}/absence`, method: 'POST', body: { delta } });
      onQueueChange();
      return;
    }
    apiReq(`/tools/gpa/${item.id}/absence`, { method: 'POST', body: JSON.stringify({ delta }) }).catch(() => {});
  }

  async function delGpa(id) {
    await persist({ ...data, gpa: data.gpa.filter((x) => x.id !== id) });
    if (id < 0) return;
    if (!navigator.onLine) {
      await outboxAdd({ path: `/tools/gpa/${id}`, method: 'DELETE' });
      onQueueChange();
      return;
    }
    apiReq(`/tools/gpa/${id}`, { method: 'DELETE' }).catch(() => {});
  }

  async function addSchedule(e) {
    e.preventDefault();
    if (!sCourse.trim()) return;
    const body = { day_idx: Number(sDay), time_slot: sTime.trim() || '09:00', course_name: sCourse.trim(), room: sRoom.trim() };
    setSCourse(''); setSRoom('');
    if (!navigator.onLine) {
      const temp = { id: -Date.now(), ...body };
      await persist({ ...data, schedule: [...data.schedule, temp] });
      await outboxAdd({ path: '/tools/schedule', method: 'POST', body });
      onQueueChange();
      return;
    }
    try {
      const res = await apiReq('/tools/schedule', { method: 'POST', body: JSON.stringify(body) });
      await persist({ ...data, schedule: [...data.schedule, res.item] });
    } catch (err) { alert(err.message); }
  }

  async function delSchedule(id) {
    await persist({ ...data, schedule: data.schedule.filter((x) => x.id !== id) });
    if (id < 0) return;
    if (!navigator.onLine) {
      await outboxAdd({ path: `/tools/schedule/${id}`, method: 'DELETE' });
      onQueueChange();
      return;
    }
    apiReq(`/tools/schedule/${id}`, { method: 'DELETE' }).catch(() => {});
  }

  async function addExam(e) {
    e.preventDefault();
    if (!eTitle.trim() || !eDate) return;
    const body = { title: eTitle.trim(), exam_date: eDate };
    setETitle(''); setEDate('');
    if (!navigator.onLine) {
      const temp = { id: -Date.now(), ...body };
      await persist({ ...data, exams: [...data.exams, temp] });
      await outboxAdd({ path: '/tools/exams', method: 'POST', body });
      onQueueChange();
      return;
    }
    try {
      const res = await apiReq('/tools/exams', { method: 'POST', body: JSON.stringify(body) });
      await persist({ ...data, exams: [...data.exams, res.item] });
    } catch (err) { alert(err.message); }
  }

  async function delExam(id) {
    await persist({ ...data, exams: data.exams.filter((x) => x.id !== id) });
    if (id < 0) return;
    if (!navigator.onLine) {
      await outboxAdd({ path: `/tools/exams/${id}`, method: 'DELETE' });
      onQueueChange();
      return;
    }
    apiReq(`/tools/exams/${id}`, { method: 'DELETE' }).catch(() => {});
  }

  const mm = String(Math.floor(pSec / 60)).padStart(2, '0');
  const ss = String(pSec % 60).padStart(2, '0');

  return (
    <div>
      <div className="chips">
        <button className={`chip ${sub === 'gpa' ? 'active' : ''}`} onClick={() => setSub('gpa')}>📊 GNO & Devamsızlık</button>
        <button className={`chip ${sub === 'schedule' ? 'active' : ''}`} onClick={() => setSub('schedule')}>📅 Ders Programı</button>
        <button className={`chip ${sub === 'exams' ? 'active' : ''}`} onClick={() => setSub('exams')}>⏳ Sınavlar</button>
        <button className={`chip ${sub === 'pomo' ? 'active' : ''}`} onClick={() => setSub('pomo')}>🍅 Pomodoro</button>
      </div>

      {sub === 'gpa' && (
        <>
          <div className="card" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <div>
              <div style={{ fontSize: 12, color: 'var(--muted)' }}>Tahmini GNO ({online ? 'Eşitlendi' : 'Çevrimdışı'})</div>
              <div style={{ fontSize: 30, fontWeight: 800, color: '#818cf8' }}>{gpaVal}</div>
            </div>
            <div style={{ textAlign: 'right' }}>
              <div style={{ fontWeight: 700 }}>{totalCred} Kredi</div>
              <div style={{ fontSize: 12, color: 'var(--muted)' }}>{data.gpa.length} Ders</div>
            </div>
          </div>

          <form className="card" onSubmit={addGpa} style={{ display: 'grid', gap: 8 }}>
            <input className="input" placeholder="Ders adı (örn: Fizik I)" value={gName} onChange={(e) => setGName(e.target.value)} required />
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 6 }}>
              <input className="input" type="number" step="0.5" min="1" placeholder="Kredi" value={gCred} onChange={(e) => setGCred(e.target.value)} />
              <select className="select" value={gGrade} onChange={(e) => setGGrade(e.target.value)}>
                {Object.keys(GRADE_PTS).map((g) => <option key={g} value={g}>{g}</option>)}
              </select>
              <input className="input" type="number" min="1" placeholder="Max Dev." value={gMaxAbs} onChange={(e) => setGMaxAbs(e.target.value)} />
            </div>
            <button className="primary-btn" type="submit">Ders Ekle</button>
          </form>

          {data.gpa.map((item) => (
            <div className="card" key={item.id} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
              <div>
                <div style={{ fontWeight: 700 }}>{item.name} <span className="badge-pill">{item.grade}</span></div>
                <div style={{ fontSize: 12, color: 'var(--muted)', marginTop: 3 }}>
                  {item.credits} Kredi • Devamsızlık: <strong>{item.absences || 0}/{item.max_absences || 4}</strong>
                </div>
              </div>
              <div style={{ display: 'flex', gap: 5 }}>
                <button className="act-btn" onClick={() => changeAbs(item, -1)}>-</button>
                <button className="act-btn" onClick={() => changeAbs(item, 1)}>+</button>
                <button className="act-btn danger" onClick={() => delGpa(item.id)}>✕</button>
              </div>
            </div>
          ))}
        </>
      )}

      {sub === 'schedule' && (
        <>
          <form className="card" onSubmit={addSchedule} style={{ display: 'grid', gap: 8 }}>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 6 }}>
              <select className="select" value={sDay} onChange={(e) => setSDay(e.target.value)}>
                {DAYS.map((d, i) => <option key={d} value={i}>{d}</option>)}
              </select>
              <input className="input" placeholder="Saat (09:00-11:00)" value={sTime} onChange={(e) => setSTime(e.target.value)} />
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: '2fr 1fr', gap: 6 }}>
              <input className="input" placeholder="Ders adı" value={sCourse} onChange={(e) => setSCourse(e.target.value)} required />
              <input className="input" placeholder="Derslik" value={sRoom} onChange={(e) => setSRoom(e.target.value)} />
            </div>
            <button className="primary-btn" type="submit">Programa Ekle</button>
          </form>

          {DAYS.map((dayName, idx) => {
            const list = data.schedule.filter((x) => Number(x.day_idx) === idx);
            if (!list.length) return null;
            return (
              <div className="card" key={dayName}>
                <div style={{ fontWeight: 800, color: '#a5b4fc', marginBottom: 8 }}>{dayName}</div>
                {list.map((s) => (
                  <div key={s.id} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '6px 0', borderTop: '1px solid var(--border)' }}>
                    <div>
                      <div style={{ fontWeight: 700, fontSize: 14 }}>{s.course_name}</div>
                      <div style={{ fontSize: 12, color: 'var(--muted)' }}>{s.time_slot}{s.room ? ` • ${s.room}` : ''}</div>
                    </div>
                    <button className="act-btn danger" onClick={() => delSchedule(s.id)}>✕</button>
                  </div>
                ))}
              </div>
            );
          })}
        </>
      )}

      {sub === 'exams' && (
        <>
          <form className="card" onSubmit={addExam} style={{ display: 'grid', gap: 8 }}>
            <input className="input" placeholder="Sınav adı (örn: Kalkülüs Vize)" value={eTitle} onChange={(e) => setETitle(e.target.value)} required />
            <input className="input" type="date" value={eDate} onChange={(e) => setEDate(e.target.value)} required />
            <button className="primary-btn" type="submit">Sınav Ekle</button>
          </form>

          {data.exams.length === 0 ? (
            <div className="card" style={{ textAlign: 'center', color: 'var(--muted)' }}>Kayıtlı sınav bulunmuyor.</div>
          ) : (
            data.exams.map((ex) => (
              <div className="card" key={ex.id} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <div>
                  <div style={{ fontWeight: 700 }}>{ex.title}</div>
                  <div style={{ fontSize: 12, color: 'var(--muted)', marginTop: 2 }}>{ex.exam_date}</div>
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                  <span className="badge-pill">{daysLeftText(ex.exam_date)}</span>
                  <button className="act-btn danger" onClick={() => delExam(ex.id)}>✕</button>
                </div>
              </div>
            ))
          )}
        </>
      )}

      {sub === 'pomo' && (
        <div className="card" style={{ textAlign: 'center' }}>
          <div style={{ fontSize: 12, color: 'var(--muted)' }}>%100 Çevrimdışı Odak Sayacı</div>
          <div className="pomo-clock">{mm}:{ss}</div>
          <div style={{ display: 'flex', justifyContent: 'center', gap: 8, marginBottom: 14 }}>
            {[25, 50, 5].map((m) => (
              <button
                key={m}
                className={`chip ${pPreset === m ? 'active' : ''}`}
                onClick={() => { setPRun(false); setPPreset(m); setPSec(m * 60); }}
              >
                {m} dk
              </button>
            ))}
          </div>
          <div style={{ display: 'flex', justifyContent: 'center', gap: 8 }}>
            <button className="primary-btn" onClick={() => setPRun((r) => !r)}>
              {pRun ? 'Duraklat' : 'Başlat'}
            </button>
            <button className="act-btn" onClick={() => { setPRun(false); setPSec(pPreset * 60); }}>
              Sıfırla
            </button>
          </div>
          <div className="stat-grid" style={{ gridTemplateColumns: '1fr 1fr', marginTop: 16 }}>
            <div className="stat-box">
              <div style={{ fontWeight: 800 }}>{pStats.sessions}</div>
              <div style={{ fontSize: 11, color: 'var(--muted)' }}>Tamamlanan Oturum</div>
            </div>
            <div className="stat-box">
              <div style={{ fontWeight: 800 }}>{pStats.minutes} dk</div>
              <div style={{ fontSize: 11, color: 'var(--muted)' }}>Toplam Odak</div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
