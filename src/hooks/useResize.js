import { useCallback } from 'react'

export default function useResize({ onResize, direction = 'horizontal' }) {

    const onMouseDown = useCallback((e) => {
        e.preventDefault()
        e.stopPropagation()
        
        const startPos = direction === 'horizontal' ? e.clientX : e.clientY

        const onMouseMove = (evt) => {
            const currentPos = direction === 'horizontal' ? evt.clientX : evt.clientY
            const delta = currentPos - startPos
            onResize(delta, startPos, currentPos)
        }

        const onMouseUp = () => {
            document.removeEventListener('mousemove', onMouseMove)
            document.removeEventListener('mouseup', onMouseUp)
            document.body.style.cursor = ''
            document.body.style.userSelect = ''
        }

        document.body.style.cursor = direction === 'horizontal' ? 'col-resize' : 'row-resize'
        document.body.style.userSelect = 'none'
        document.addEventListener('mousemove', onMouseMove)
        document.addEventListener('mouseup', onMouseUp)
    }, [onResize, direction])

    return { onMouseDown }
}

