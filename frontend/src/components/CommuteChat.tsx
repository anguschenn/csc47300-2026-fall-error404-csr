import { useEffect, useRef, useState, type FormEvent } from 'react'
import { CommuteRequestError, commuteService } from '../services/commuteService'
import type { CommuteMessage } from '../types/commuteTrip'

interface CommuteChatProps {
  tripId: string
  token: string
  userId: string
}

const MESSAGE_LIMIT = 1000
const CHAT_REFRESH_MS = 5000
const messageTime = new Intl.DateTimeFormat(undefined, { dateStyle: 'short', timeStyle: 'short' })

function accessEnded(error: unknown) {
  return error instanceof CommuteRequestError && [401, 403, 404].includes(error.status)
}

export function CommuteChat({ tripId, token, userId }: CommuteChatProps) {
  const [messages, setMessages] = useState<CommuteMessage[]>([])
  const [draft, setDraft] = useState('')
  const [loading, setLoading] = useState(true)
  const [sending, setSending] = useState(false)
  const [loadError, setLoadError] = useState('')
  const [sendError, setSendError] = useState('')
  const [accessDenied, setAccessDenied] = useState(false)
  const pendingSend = useRef(false)
  const revision = useRef(0)
  const messageList = useRef<HTMLDivElement>(null)
  const followNewest = useRef(true)

  useEffect(() => {
    if (accessDenied) return
    let pendingRead: AbortController | null = null

    async function loadHistory() {
      if (pendingSend.current || pendingRead) return
      const request = new AbortController()
      pendingRead = request
      const current = revision.current
      try {
        const history = await commuteService.listMessages(token, tripId, request.signal)
        if (!request.signal.aborted && current === revision.current) {
          setMessages(history)
          setLoadError('')
        }
      } catch (err) {
        if (!request.signal.aborted && current === revision.current) {
          if (accessEnded(err)) {
            setMessages([])
            setAccessDenied(true)
          }
          setLoadError(err instanceof Error ? err.message : 'Could not load group messages.')
        }
      } finally {
        pendingRead = null
        if (!request.signal.aborted) setLoading(false)
      }
    }

    void loadHistory()
    const timer = window.setInterval(() => { void loadHistory() }, CHAT_REFRESH_MS)
    return () => {
      window.clearInterval(timer)
      pendingRead?.abort()
    }
  }, [accessDenied, token, tripId])

  useEffect(() => {
    const list = messageList.current
    if (list && followNewest.current) list.scrollTop = list.scrollHeight
  }, [messages])

  async function send(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const body = draft.trim()
    if (!body || accessDenied || pendingSend.current) return
    pendingSend.current = true
    revision.current++
    setSending(true)
    setSendError('')
    try {
      const message = await commuteService.sendMessage(token, tripId, body)
      followNewest.current = true
      setMessages((previous) => [...previous, message])
      setDraft('')
    } catch (err) {
      if (accessEnded(err)) {
        setMessages([])
        setAccessDenied(true)
        setLoadError('')
      }
      setSendError(err instanceof Error ? err.message : 'Could not send your message.')
    } finally {
      pendingSend.current = false
      setSending(false)
    }
  }

  return (
    <section className="sc-chat" aria-labelledby={`sc-chat-heading-${tripId}`}>
      <h5 id={`sc-chat-heading-${tripId}`}>Messages</h5>
      {loading && <p role="status">Loading messages…</p>}
      {loadError && <p className="sc-chat-feedback" role="alert">{loadError}</p>}
      {sendError && <p className="sc-chat-feedback" role="alert">{sendError}</p>}
      {!loading && !loadError && messages.length === 0 && !accessDenied && <p>No messages yet.</p>}
      {!accessDenied && messages.length > 0 && (
        <div className="sc-chat-history" role="log" aria-label="Messages" tabIndex={0} ref={messageList}
          onScroll={(event) => {
            const list = event.currentTarget
            followNewest.current = list.scrollHeight - list.scrollTop - list.clientHeight < 20
          }}>
          <ol>
            {messages.map((message) => (
              <li key={message.id}>
                <div className="sc-chat-message-meta">
                  <strong>{message.author.id === userId ? 'You' : message.author.display_name}</strong>
                  <time dateTime={message.created_at}>{messageTime.format(new Date(message.created_at))}</time>
                </div>
                <p>{message.body}</p>
              </li>
            ))}
          </ol>
        </div>
      )}
      {!accessDenied && (
        <form className="sc-chat-compose" onSubmit={(event) => { void send(event) }}>
          <input aria-label="Message" placeholder="Write a message" maxLength={MESSAGE_LIMIT}
            value={draft} onChange={(event) => setDraft(event.target.value)} readOnly={sending} />
          <button type="submit" className="sc-primary" disabled={loading || sending || !draft.trim()}>
            {sending ? 'Sending…' : 'Send'}
          </button>
        </form>
      )}
    </section>
  )
}
