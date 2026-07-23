/**
 * Toolbar Component
 */
export function initToolBar() {
    const toolBtns = document.querySelectorAll('nav .tool-btn');
    toolBtns.forEach(btn => {
        if (btn.title) {
            btn.addEventListener('click', () => {
                toolBtns.forEach(b => {
                    if (b.title) b.classList.remove('active');
                });
                btn.classList.add('active');
            });
        }
    });
}
