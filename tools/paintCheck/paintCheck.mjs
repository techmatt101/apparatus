// Runs a game's paint check page (`runPaintCheck`, client/devPages) in Chrome and prints its summary: every picture
// painted by the paint worker and on the page, timed and compared. A game runs it from a thin script of its own,
// `runPaintCheckTool({ command, page })`:
//
//   node <the game's script> <base url> [--port 9444] [--attach]
//
// Headless and muted Chrome of its own on --port (9444 unless said), or with --attach a browser already listening there
// (a phone's Chrome through `adb forward tcp:9444 localabstract:chrome_devtools_remote`, its own screen size kept).
// Exits 1 on any unexcused mismatch, any error in the check or the page's console, or any picture not compared.
import { Chrome } from '../drawShots/chrome.mjs';

const WAIT_MS = 10 * 60 * 1000;

/** Runs the check: `config.command` is how the game runs it (for the usage line), `config.page` the page's path from the base URL. */
export async function runPaintCheckTool(config, argv = process.argv.slice(2)) {
    const args = argv;
    const base = args.find((arg) => !arg.startsWith('--') && !/^\d+$/.test(arg));
    const portAt = args.indexOf('--port');
    const port = portAt >= 0 ? Number(args[portAt + 1]) : 9444;
    const attach = args.includes('--attach');
    if (base === undefined || !Number.isFinite(port)) {
        console.error(`Usage: ${config.command} <base url> [--port 9444] [--attach]`);
        process.exit(2);
    }

    const chrome = await Chrome.launch({ port, attach });
    let page = null;
    let failed = true;
    try {
        page = await chrome.page({ sized: !attach });
        const url = `${base.replace(/\/$/, '')}${config.page}`;
        await page.open(url);
        await page.until('window.paintCheck && window.paintCheck.done', WAIT_MS);
        const check = await page.eval('window.paintCheck');
        if (check.results === null) {
            console.log(`paint check failed: ${check.error}`);
        } else {
            const results = check.results;
            for (const line of results.summary) console.log(line);
            const pageErrors = page.errors;
            for (const line of pageErrors.slice(0, 5)) console.log(`  page: ${line}`);
            const everyCompared = results.compared === results.pictures;
            if (!everyCompared) console.log(`  only ${results.compared} of ${results.pictures} pictures were compared`);
            failed = results.mismatched > 0 || results.errors.length > 0 || pageErrors.length > 0 || !everyCompared;
        }
    } catch (error) {
        console.log(`paint check failed: ${error.message}`);
    } finally {
        if (attach) await page?.closeTab();
        else page?.close();
        chrome.close();
    }
    process.exit(failed ? 1 : 0);
}
