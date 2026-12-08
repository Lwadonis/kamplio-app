import React, { useEffect, useState } from 'react';
import { Chess } from 'chess.js';

const GLYPHS = {
  wp: '♙', wn: '♘', wb: '♗', wr: '♖', wq: '♕', wk: '♔',
  bp: '♟', bn: '♞', bb: '♝', br: '♜', bq: '♛', bk: '♚'
};
const VALS = { p: 10, n: 32, b: 33, r: 50, q: 90, k: 900 };
const CENTER = new Set(['d4', 'd5', 'e4', 'e5']);

function pickBotMove(fen, level) {
  const g = new Chess(fen);
  const moves = g.moves({ verbose: true });
  if (!moves.length) return null;
  if (level === 'easy') {
    const caps = moves.filter((m) => m.captured);
    const pool = caps.length && Math.random() < 0.65 ? caps : moves;
    return pool[Math.floor(Math.random() * pool.length)];
  }
  let best = moves[0];
  let bestScore = -1e9;
  for (const m of moves) {
    const test = new Chess(fen);
    test.move(m);
    let score = Math.random() * 2;
    if (test.isCheckmate()) return m;
    if (m.captured) score += (VALS[m.captured] || 10) * 1.4 - (VALS[m.piece] || 10) * 0.2;
    if (CENTER.has(m.to)) score += 4;
    if (test.inCheck()) score += 5;
    // Rakibin en iyi karsi yemesi
    const opp = test.moves({ verbose: true });
    let worstPenalty = 0;
    for (const om of opp) {
      if (om.captured) worstPenalty = Math.max(worstPenalty, VALS[om.captured] || 0);
    }
    score -= worstPenalty * 0.85;
    if (score > bestScore) { bestScore = score; best = m; }
  }
  return best;
}

export default function ChessTab() {
  const [fen, setFen] = useState(() => {
    try { return localStorage.getItem('kmp_chess_fen') || new Chess().fen(); }
    catch { return new Chess().fen(); }
  });
  const [selected, setSelected] = useState(null);
  const [targets, setTargets] = useState([]);
  const [lastMove, setLastMove] = useState(null);
  const [level, setLevel] = useState('medium');
  const [flipped, setFlipped] = useState(false);

  const game = new Chess(fen);
  const board = game.board();

  useEffect(() => {
    try { localStorage.setItem('kmp_chess_fen', fen); } catch {}
  }, [fen]);

  useEffect(() => {
    const g = new Chess(fen);
    if (g.isGameOver() || g.turn() !== 'b') return;
    const t = setTimeout(() => {
      const m = pickBotMove(fen, level);
      if (!m) return;
      g.move(m);
      setLastMove({ from: m.from, to: m.to });
      setFen(g.fen());
    }, 280);
    return () => clearTimeout(t);
  }, [fen, level]);

  function onSquareClick(sq) {
    if (game.isGameOver() || game.turn() !== 'w') return;
    if (selected && targets.includes(sq)) {
      const next = new Chess(fen);
      try {
        const mv = next.move({ from: selected, to: sq, promotion: 'q' });
        if (mv) {
          setLastMove({ from: mv.from, to: mv.to });
          setFen(next.fen());
          setSelected(null);
          setTargets([]);
          return;
        }
      } catch {}
    }
    const piece = game.get(sq);
    if (piece && piece.color === 'w') {
      setSelected(sq);
      setTargets(game.moves({ square: sq, verbose: true }).map((m) => m.to));
    } else {
      setSelected(null);
      setTargets([]);
    }
  }

  function resetGame() {
    setFen(new Chess().fen());
    setSelected(null);
    setTargets([]);
    setLastMove(null);
  }

  let statusText = game.turn() === 'w' ? 'Sıra sende (Beyaz)' : 'Bot düşünüyor...';
  if (game.isCheckmate()) statusText = game.turn() === 'w' ? 'Şah Mat — Bot kazandı!' : 'Şah Mat — Kazandın! 🏆';
  else if (game.isDraw()) statusText = 'Berabere!';
  else if (game.inCheck()) statusText += ' • Şah!';

  const rows = flipped ? [...Array(8).keys()].reverse() : [...Array(8).keys()];
  const cols = flipped ? [...Array(8).keys()].reverse() : [...Array(8).keys()];
  const files = 'abcdefgh';

  return (
    <div>
      <div className="card" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
        <div>
          <div style={{ fontWeight: 800, fontSize: 15 }}>Çevrimdışı Satranç</div>
          <div style={{ fontSize: 12, color: '#a5b4fc' }}>{statusText}</div>
        </div>
        <select className="select" style={{ width: 'auto', padding: '6px 10px' }} value={level} onChange={(e) => setLevel(e.target.value)}>
          <option value="easy">Kolay Bot</option>
          <option value="medium">Orta Bot</option>
        </select>
      </div>

      <div className="chess-board">
        {rows.map((r) =>
          cols.map((c) => {
            const sq = files[c] + (8 - r);
            const cell = board[r][c];
            const isLight = (r + c) % 2 === 0;
            const isSel = selected === sq;
            const isLast = lastMove && (lastMove.from === sq || lastMove.to === sq);
            const isTarget = targets.includes(sq);
            return (
              <div
                key={sq}
                className={`chess-sq ${isLight ? 'sq-light' : 'sq-dark'} ${isSel ? 'sq-sel' : ''} ${isLast ? 'sq-last' : ''}`}
                onClick={() => onSquareClick(sq)}
              >
                {cell && (
                  <span className={cell.color === 'w' ? 'piece-w' : 'piece-b'}>
                    {GLYPHS[cell.color + cell.type]}
                  </span>
                )}
                {isTarget && <span className="move-dot" />}
              </div>
            );
          })
        )}
      </div>

      <div style={{ display: 'flex', gap: 8, justifyContent: 'center', marginTop: 12 }}>
        <button className="primary-btn" onClick={resetGame}>Yeni Oyun</button>
        <button className="act-btn" onClick={() => setFlipped((f) => !f)}>Tahtayı Çevir</button>
      </div>
    </div>
  );
}
