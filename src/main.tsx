import { createRoot } from 'react-dom/client'
import './index.css'
import Host from './Host.tsx'
import Phone from './Phone.tsx'

const params = new URLSearchParams(location.search)
const room = params.get('room')?.toUpperCase()

createRoot(document.getElementById('root')!).render(params.has('fan') && room ? <Phone room={room} /> : <Host />)
