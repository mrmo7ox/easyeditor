const puppeteer = require('puppeteer');

(async () => {
    try {
        const browser = await puppeteer.launch();
        const page = await browser.newPage();
        
        page.on('console', msg => {
            if (msg.type() === 'error' || msg.type() === 'warning') {
                console.log(`[${msg.type()}] ${msg.text()}`);
            }
        });

        page.on('pageerror', error => {
            console.log(`[pageerror] ${error.message}`);
        });

        await page.goto('http://localhost:5173', { waitUntil: 'networkidle2', timeout: 10000 });
        console.log("Page loaded successfully.");
        
        await browser.close();
    } catch (e) {
        console.error(e);
    }
})();
