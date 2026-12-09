import engineWorkerUrl from 'stockfish/bin/stockfish-19-lite-single.js?url'
import wasmUrl from 'stockfish/bin/stockfish-19-lite-single.wasm?url'

export function createStockfishWorker() {
  // Keep the WASM binary in the build alongside the worker script.
  void wasmUrl
  return new Worker(engineWorkerUrl)
}
