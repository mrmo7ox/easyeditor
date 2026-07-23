/**
 * Top Menu Bar Component
 */
export function initTopMenuBar() {
    const menuItems = document.querySelectorAll('header span');
    menuItems.forEach(item => {
        item.addEventListener('click', () => {
            // Menu dropdown placeholder action
            const action = item.textContent.trim();
            if (action && action !== 'Motion Studio v2.0') {
                console.log(`Menu clicked: ${action}`);
            }
        });
    });
}
