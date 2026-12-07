const { chromium, errors } = require('playwright');

const COINMARKETCAP = 'https://coinmarketcap.com';
const YAHOO = 'https://query2.finance.yahoo.com';
const ISTRUZIONI = 'Uso: node index.js <nome o ticker> [--headless]';

function normalizza(testo) {
    return testo.trim().replace(/\s+/g, ' ').toLowerCase();
}

async function apriPagina(pagina, url) {
    const risposta = await pagina.goto(url, { waitUntil: 'domcontentloaded' });
    if (!risposta?.ok()) {
        throw new Error(`risposta HTTP ${risposta?.status() ?? 'assente'}`);
    }
    return risposta;
}

async function cercaSuCoinMarketCap(pagina, ricerca) {
    await apriPagina(pagina, COINMARKETCAP);
    await pagina.getByText('Search', { exact: true }).first().click();
    await pagina.locator('[data-test="global-header__search-input"]').fill(ricerca);

    // Cerca soltanto fra i risultati delle valute e aspetta il caricamento dinamico.
    // Un nome esatto ha precedenza su un ticker coincidente.
    const risultato = await pagina.waitForFunction((testo) => {
        const normalizzaCampo = (campo) => campo.trim().replace(/\s+/g, ' ').toLowerCase();
        const link = Array.from(document.querySelectorAll(
            'a[data-test="global-search-result"][href^="/currencies/"]'
        )).filter((elemento) => elemento.getClientRects().length > 0);
        const risultati = link.map((elemento) => ({
            url: elemento.href,
            nome: elemento.querySelector('img[alt]')?.alt ?? '',
            righe: elemento.innerText.split('\n').map(normalizzaCampo),
        }));
        return risultati.find(({ nome }) => normalizzaCampo(nome) === testo)
            || risultati.find(({ nome, righe }) =>
                nome && righe.includes(testo) && !/tokenized stock|derivatives/i.test(nome))
            || null;
    }, normalizza(ricerca), { timeout: 8000 }).catch((errore) => {
        if (errore instanceof errors.TimeoutError) return null;
        throw errore;
    });
    if (!risultato) return null;

    const { url, nome } = await risultato.jsonValue();
    await apriPagina(pagina, url);
    const prezzo = pagina.locator('[data-test="text-cdp-price-display"]').first();
    const variazione = prezzo.locator('..').locator('[data-role="percentage-value"] [data-change]');
    const [valore, testoVariazione, direzione] = await Promise.all([
        prezzo.innerText(),
        variazione.innerText(),
        variazione.getAttribute('data-change'),
    ]);

    // CoinMarketCap rappresenta il segno con una freccia accanto alla percentuale.
    const percentuale = testoVariazione.match(/\d[\d.,]*\s*%/)?.[0];
    if (!/\d/.test(valore) || !percentuale || !/\(\s*24h\s*\)/i.test(testoVariazione)) {
        throw new Error('prezzo o variazione a 24 ore non disponibili');
    }
    const segno = /^0(?:[.,]0+)?\s*%$/.test(percentuale) ? '' : direzione === 'down' ? '-' : '+';
    return { nome, url, valore, variazione: `${segno}${percentuale} (24 ore)`, fonte: 'CoinMarketCap' };
}

async function cercaSuYahoo(pagina, ricerca) {
    // Il browser apre gli endpoint pubblici usati dalla ricerca e dal grafico.
    const urlRicerca = new URL('/v1/finance/search', YAHOO);
    urlRicerca.search = new URLSearchParams({ q: ricerca, quotesCount: '10', newsCount: '0' });
    const risposta = await apriPagina(pagina, urlRicerca.href);
    const { quotes } = await risposta.json();
    if (!Array.isArray(quotes)) throw new Error('risposta di ricerca inattesa');

    const candidati = quotes.filter(({ symbol }) => typeof symbol === 'string' && symbol);
    const testo = normalizza(ricerca);
    const asset = candidati.find(({ symbol }) => normalizza(symbol) === testo)
        || candidati.find(({ shortname, longname }) =>
            [shortname, longname].some((nome) => typeof nome === 'string' && normalizza(nome) === testo))
        || candidati[0];
    if (!asset) return null;

    const ticker = encodeURIComponent(asset.symbol);
    const urlGrafico = `${YAHOO}/v8/finance/chart/${ticker}?range=1d&interval=5m`;
    const rispostaGrafico = await apriPagina(pagina, urlGrafico);
    const dati = await rispostaGrafico.json();
    const metadati = dati.chart?.result?.[0]?.meta;
    const prezzo = metadati?.regularMarketPrice;
    const chiusura = metadati?.chartPreviousClose ?? metadati?.previousClose;
    if (!Number.isFinite(prezzo) || !Number.isFinite(chiusura) || chiusura === 0) {
        throw new Error(`quotazione o chiusura precedente non disponibile per ${asset.symbol}`);
    }

    // Per Yahoo la variazione si misura rispetto alla chiusura precedente.
    const variazione = (prezzo - chiusura) / chiusura;
    const formatoPercentuale = new Intl.NumberFormat('it-IT', {
        style: 'percent', minimumFractionDigits: 2, maximumFractionDigits: 2, signDisplay: 'exceptZero',
    });
    return {
        nome: `${asset.longname || asset.shortname || asset.symbol} (${asset.symbol})`,
        url: `https://finance.yahoo.com/quote/${ticker}/`,
        valore: `${prezzo.toLocaleString('it-IT', { maximumFractionDigits: 12 })} ${metadati.currency ?? ''}`.trim(),
        variazione: `${formatoPercentuale.format(variazione)} (rispetto alla chiusura precedente)`,
        fonte: 'Yahoo Finance',
    };
}

async function main() {
    const argomenti = process.argv.slice(2);
    if (argomenti.includes('--help') || argomenti.includes('-h')) {
        console.log(ISTRUZIONI);
        return;
    }
    const ricerca = argomenti.filter((argomento) => argomento !== '--headless').join(' ').trim();
    if (!ricerca) {
        console.error(ISTRUZIONI);
        process.exitCode = 2;
        return;
    }

    const browser = await chromium.launch({ channel: 'chrome', headless: argomenti.includes('--headless') });
    try {
        const pagina = await browser.newPage({ locale: 'en-US' });
        pagina.setDefaultTimeout(12000);
        pagina.setDefaultNavigationTimeout(20000);
        const errori = [];

        for (const [fonte, cerca] of [
            ['CoinMarketCap', cercaSuCoinMarketCap],
            ['Yahoo Finance', cercaSuYahoo],
        ]) {
            try {
                const asset = await cerca(pagina, ricerca);
                if (!asset) continue;

                console.log(`Asset: ${asset.nome}`);
                console.log(`Valore attuale: ${asset.valore}`);
                console.log(`Variazione: ${asset.variazione}`);
                console.log(`Fonte: ${asset.fonte} (${asset.url})`);
                return;
            } catch (errore) {
                errori.push(`${fonte}: ${errore.message.split('\n')[0]}`);
            }
        }

        if (errori.length) {
            throw new Error(`impossibile verificare "${ricerca}". ${errori.join(' | ')}`);
        }
        throw new Error(`asset non trovato per "${ricerca}". Controlla il nome o il ticker.`);
    } finally {
        // Chiudi Chrome anche quando la ricerca o la lettura del prezzo fallisce.
        await browser.close();
    }
}

main().catch((errore) => {
    console.error(`Errore: ${errore.message.split('\n')[0]}`);
    process.exitCode = 1;
});
