import { useRef, useState } from 'react'
import { Chess, type Square } from 'chess.js'
import { Chessboard } from 'react-chessboard'
import { createStockfishWorker } from './stockfish'
import './App.css'

type Orientation = 'white' | 'black'
type Theme = 'light' | 'dark'
type Opponent = 'human' | 'computer'
type MoveSquares = { from: string; to: string }

const initialGame = new Chess()
const skillLevels = Array.from({ length: 20 }, (_, index) => index + 1)

function formatMoveNumber(index: number) {
  return `${Math.floor(index / 2) + 1}.`
}

function App() {
  const gameRef = useRef(initialGame)
  const [position, setPosition] = useState(initialGame.fen())
  const [moves, setMoves] = useState<string[]>([])
  const [orientation, setOrientation] = useState<Orientation>('white')
  const [status, setStatus] = useState('En juego')
  const [opponent, setOpponent] = useState<Opponent>(() =>
    localStorage.getItem('knightline-opponent') === 'computer' ? 'computer' : 'human',
  )
  const [isThinking, setIsThinking] = useState(false)
  const [skillLevel, setSkillLevel] = useState(() => {
    const savedLevel = Number(localStorage.getItem('knightline-skill-level'))
    return Number.isInteger(savedLevel) && savedLevel >= 1 && savedLevel <= 20 ? savedLevel : 10
  })
  const [evaluationEnabled, setEvaluationEnabled] = useState(false)
  const [evaluation, setEvaluation] = useState(0)
  const [lastMove, setLastMove] = useState<MoveSquares | null>(null)
  const [theme, setTheme] = useState<Theme>(() =>
    localStorage.getItem('knightline-theme') === 'dark' ? 'dark' : 'light',
  )
  const opponentRef = useRef<Opponent>(opponent)
  const skillLevelRef = useRef(skillLevel)
  const engineRef = useRef<Worker | null>(null)
  const evaluationEnabledRef = useRef(false)
  const evaluationEngineRef = useRef<Worker | null>(null)

  const toggleTheme = () => {
    setTheme((currentTheme) => {
      const nextTheme = currentTheme === 'light' ? 'dark' : 'light'
      localStorage.setItem('knightline-theme', nextTheme)
      return nextTheme
    })
  }

  const syncGame = () => {
    const game = gameRef.current
    setPosition(game.fen())
    setMoves(game.history())
    setStatus(
      game.isCheckmate()
        ? 'Jaque mate'
        : game.isDraw()
          ? 'Tablas'
          : game.isCheck()
            ? 'Jaque'
            : 'En juego',
    )
  }

  const requestEvaluation = () => {
    if (!evaluationEnabledRef.current) return

    if (!evaluationEngineRef.current) {
      const engine = createStockfishWorker()
      engine.onmessage = ({ data }: MessageEvent<string>) => {
        const match = /score (cp|mate) (-?\d+)/.exec(data)
        if (!match) return

        const rawScore = match[1] === 'mate' ? Number(match[2]) * 100 : Number(match[2])
        const whiteScore = gameRef.current.turn() === 'w' ? rawScore : -rawScore
        setEvaluation(Math.max(-1000, Math.min(1000, whiteScore)))
      }
      engine.postMessage('uci')
      evaluationEngineRef.current = engine
    }

    evaluationEngineRef.current.postMessage('stop')
    evaluationEngineRef.current.postMessage(`position fen ${gameRef.current.fen()}`)
    evaluationEngineRef.current.postMessage('go depth 12')
  }

  const requestComputerMove = () => {
    if (opponentRef.current !== 'computer' || gameRef.current.isGameOver() || gameRef.current.turn() !== 'b') return

    if (!engineRef.current) {
      const engine = createStockfishWorker()
      engine.onmessage = ({ data }: MessageEvent<string>) => {
        const match = /^bestmove ([a-h][1-8])([a-h][1-8])([qrbn])?/.exec(data)
        if (!match) return

        setIsThinking(false)
        if (opponentRef.current !== 'computer' || gameRef.current.turn() !== 'b') return

        gameRef.current.move({
          from: match[1] as Square,
          to: match[2] as Square,
          promotion: (match[3] ?? 'q') as 'q' | 'r' | 'b' | 'n',
        })
        setLastMove({ from: match[1], to: match[2] })
        syncGame()
        requestEvaluation()
      }
      engine.onerror = () => setIsThinking(false)
      engine.postMessage('uci')
      engineRef.current = engine
    }

    setIsThinking(true)
    const level = skillLevelRef.current
    engineRef.current.postMessage(`setoption name Skill Level value ${level === 20 ? 20 : level - 1}`)
    engineRef.current.postMessage(`setoption name UCI_LimitStrength value ${level === 20 ? 'false' : 'true'}`)
    if (level < 20) {
      engineRef.current.postMessage(`setoption name UCI_Elo value ${1320 + (level - 1) * 100}`)
    }
    engineRef.current.postMessage(`position fen ${gameRef.current.fen()}`)
    engineRef.current.postMessage(`go depth ${Math.min(16, Math.max(3, level + 1))}`)
  }

  const onPieceDrop = ({ sourceSquare, targetSquare }: { sourceSquare: string; targetSquare: string | null }) => {
    if (!targetSquare || gameRef.current.isGameOver() || isThinking || (opponent === 'computer' && gameRef.current.turn() === 'b')) return false

    try {
      gameRef.current.move({
        from: sourceSquare as Square,
        to: targetSquare as Square,
        promotion: 'q',
      })
      setLastMove({ from: sourceSquare, to: targetSquare })
      syncGame()
      requestEvaluation()
      requestComputerMove()
      return true
    } catch {
      return false
    }
  }

  const resetGame = () => {
    engineRef.current?.postMessage('stop')
    setIsThinking(false)
    gameRef.current = new Chess()
    setLastMove(null)
    syncGame()
    requestEvaluation()
  }

  const undoMove = () => {
    gameRef.current.undo()
    setLastMove(null)
    syncGame()
    requestEvaluation()
  }

  const changeOpponent = (nextOpponent: Opponent) => {
    opponentRef.current = nextOpponent
    localStorage.setItem('knightline-opponent', nextOpponent)
    setOpponent(nextOpponent)
    setOrientation('white')
    resetGame()
  }

  const changeSkillLevel = (nextLevel: number) => {
    skillLevelRef.current = nextLevel
    localStorage.setItem('knightline-skill-level', String(nextLevel))
    setSkillLevel(nextLevel)
    resetGame()
  }

  const toggleEvaluation = () => {
    const nextEnabled = !evaluationEnabledRef.current
    evaluationEnabledRef.current = nextEnabled
    setEvaluationEnabled(nextEnabled)

    if (nextEnabled) {
      requestEvaluation()
      return
    }

    evaluationEngineRef.current?.terminate()
    evaluationEngineRef.current = null
    setEvaluation(0)
  }

  const evaluationPercent = Math.max(4, Math.min(96, 50 + evaluation / 20))
  const evaluationLabel = evaluation === 0 ? '0.0' : `${evaluation > 0 ? '+' : ''}${(evaluation / 100).toFixed(1)}`

  return (
    <main className={`app-shell ${theme === 'dark' ? 'dark-theme' : ''}`}>
      <nav className="topbar" aria-label="Navegación principal">
        <a className="brand" href="#inicio" aria-label="Knightline inicio">
          <span className="brand-mark">N</span>
          <span>Knightline</span>
        </a>
        <div className="nav-links">
          <a className="active" href="#partida">Partida</a>
          <a href="#aprender">Aprender</a>
          <a href="#analisis">Análisis</a>
        </div>
        <div className="topbar-actions">
          <button className="theme-button" type="button" onClick={toggleTheme} aria-label={theme === 'light' ? 'Activar modo oscuro' : 'Activar modo claro'}>
            <span aria-hidden="true">{theme === 'light' ? 'DARK' : 'LIGHT'}</span>
          </button>
          <button className="profile-button" type="button" aria-label="Abrir perfil">AM</button>
        </div>
      </nav>

      <section className="game-layout" id="partida">
        <div className="board-section">
          <div className="game-heading">
            <div>
              <p className="eyebrow">Partida rápida</p>
              <h1>Tu tablero</h1>
            </div>
            <span className={`status-pill ${status === 'En juego' ? 'live' : ''}`}>{status}</span>
          </div>

          <div className="player-card opponent">
            <div className="avatar dark-avatar">MC</div>
            <div className="player-meta">
              <strong>{opponent === 'computer' ? 'Stockfish 19' : 'Marina Costa'}</strong>
              <span>{opponent === 'computer' ? `Máquina · Nivel ${skillLevel}` : 'Negras · 1,842'}</span>
            </div>
            <time>{isThinking ? 'piensa...' : '09:48'}</time>
          </div>

          <div className="board-area">
            {evaluationEnabled && (
              <div className="evaluation-bar" aria-label={`Evaluación: ${evaluationLabel}`} title={`Evaluación: ${evaluationLabel}`}>
                <span className="evaluation-label">{evaluationLabel}</span>
                <div className="white-evaluation" style={{ height: `${evaluationPercent}%` }} />
              </div>
            )}
            <div className="board-frame">
              <Chessboard
                options={{
                  position,
                  boardOrientation: orientation,
                  onPieceDrop,
                  showNotation: true,
                  allowDrawingArrows: true,
                  animationDurationInMs: 180,
                  darkSquareStyle: { backgroundColor: theme === 'dark' ? '#82523c' : '#a86b49' },
                  lightSquareStyle: { backgroundColor: theme === 'dark' ? '#d3bb91' : '#f2dfbc' },
                  squareStyles: lastMove
                    ? {
                        [lastMove.from]: { backgroundColor: 'rgba(238, 196, 74, 0.52)' },
                        [lastMove.to]: { backgroundColor: 'rgba(238, 196, 74, 0.7)' },
                      }
                    : {},
                  boardStyle: { borderRadius: '4px' },
                }}
              />
            </div>
          </div>

          <div className="player-card you">
            <div className="avatar">AM</div>
            <div className="player-meta">
              <strong>Albert M.</strong>
              <span>Blancas · 1,706</span>
            </div>
            <time>10:00</time>
          </div>
        </div>

        <aside className="game-panel" aria-label="Información de partida">
          <div className="panel-heading">
            <div>
              <p className="eyebrow">Casual · 10 min</p>
              <h2>Partida 01</h2>
            </div>
            <button className="more-button" type="button" aria-label="Más opciones">•••</button>
          </div>

          <label className="opponent-select">
            <span>Rival</span>
            <select value={opponent} onChange={(event) => changeOpponent(event.target.value as Opponent)}>
              <option value="human">Jugador local</option>
              <option value="computer">Stockfish 19</option>
            </select>
          </label>

          {opponent === 'computer' && (
            <label className="opponent-select">
              <span>Nivel</span>
              <select value={skillLevel} onChange={(event) => changeSkillLevel(Number(event.target.value))}>
                {skillLevels.map((level) => (
                  <option key={level} value={level}>Nivel {level}{level === 20 ? ' (máximo)' : ''}</option>
                ))}
              </select>
            </label>
          )}

          <button className={`evaluation-toggle ${evaluationEnabled ? 'enabled' : ''}`} type="button" onClick={toggleEvaluation} aria-pressed={evaluationEnabled}>
            <span>Barra de evaluación</span>
            <span className="toggle-track" aria-hidden="true"><span /></span>
          </button>

          <div className="panel-tabs" role="tablist" aria-label="Panel de partida">
            <button className="selected" type="button" role="tab" aria-selected="true">Movimientos</button>
            <button type="button" role="tab" aria-selected="false">Detalles</button>
          </div>

          <div className="moves-list" aria-label="Historial de movimientos">
            {moves.length === 0 ? (
              <p className="empty-state">Haz tu primer movimiento para comenzar la partida.</p>
            ) : (
              moves.map((move, index) => (
                <div className="move-row" key={`${move}-${index}`}>
                  {index % 2 === 0 && <span>{formatMoveNumber(index)}</span>}
                  <strong>{move}</strong>
                </div>
              ))
            )}
          </div>

          <div className="game-controls">
            <button className="control-button" type="button" onClick={undoMove} disabled={moves.length === 0}>
              <span aria-hidden="true">↶</span> Deshacer
            </button>
            <button className="control-button" type="button" onClick={() => setOrientation(orientation === 'white' ? 'black' : 'white')}>
              <span aria-hidden="true">↕</span> Girar tablero
            </button>
            <button className="new-game-button" type="button" onClick={resetGame}>Nueva partida</button>
          </div>
        </aside>
      </section>
    </main>
  )
}

export default App
