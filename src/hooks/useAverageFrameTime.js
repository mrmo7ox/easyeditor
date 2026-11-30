import { useEffect, useState } from 'react'
import { getAverageFrameTime } from '../engine/renderStats'

const POLL_INTERVAL_MS = 500

export default function useAverageFrameTime() {
  const [frameTime, setFrameTime] = useState(getAverageFrameTime)

  useEffect(() => {
    const id = setInterval(() => setFrameTime(getAverageFrameTime()), POLL_INTERVAL_MS)
    return () => clearInterval(id)
  }, [])

  return frameTime
}
