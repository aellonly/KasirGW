import { Component, type ReactNode } from 'react'
import { createRoot } from 'react-dom/client'
import './app.css'
import { App } from './App'
import { Btn, Empty } from './ui'

/** Tanpa ini, satu kesalahan tampilan membuat seluruh layar kosong. */
class Guard extends Component<{ children: ReactNode }, { error: Error | null }> {
  state = { error: null as Error | null }
  static getDerivedStateFromError(error: Error) {
    return { error }
  }
  render() {
    const { error } = this.state
    if (!error) return this.props.children
    return (
      <div className="setup">
        <Empty title="Layar perlu dimuat ulang" text="Transaksi yang sudah lunas tetap tersimpan, dan isi keranjang tidak hilang.">
          <Btn kind="main" onClick={() => location.reload()}>Muat ulang</Btn>
          <small>{error.message}</small>
        </Empty>
      </div>
    )
  }
}

createRoot(document.getElementById('root')!).render(
  <Guard>
    <App />
  </Guard>,
)
