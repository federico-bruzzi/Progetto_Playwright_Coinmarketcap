# Quotazioni da terminale con Playwright

`index.js` apre Google Chrome con Playwright, cerca un asset per nome o ticker e stampa il prezzo, la variazione percentuale e il link alla fonte.

## Requisiti e installazione

- Node.js 20 o successivo con npm.
- Google Chrome installato.
- Una connessione Internet con accesso a CoinMarketCap e Yahoo Finance.

Nella cartella del progetto, esegui:

```powershell
npm ci
```

Il progetto usa il canale `chrome` di Playwright per avviare l'installazione di Google Chrome presente sul computer.

## Utilizzo

```powershell
node index.js Ethereum
node index.js BTC
node index.js AAPL
node index.js "Microsoft Corporation"
npm start -- "Berkshire Hathaway"
```

Chrome si apre con una finestra e si chiude al termine della ricerca. Usa `--headless` per eseguire il browser senza finestra e `--help` per visualizzare la sintassi.

```powershell
node index.js AAPL --headless
node index.js --help
```

## Come funziona

1. Lo script legge gli argomenti con `process.argv`. Le virgolette permettono di passare un nome composto come singolo argomento.
2. Su CoinMarketCap apre la ricerca del sito e cerca una corrispondenza esatta per nome o ticker. Per la ricerca per ticker scarta i risultati indicati come azioni tokenizzate o derivati.
3. Se CoinMarketCap non restituisce una quotazione, cerca su Yahoo Finance. Dà precedenza al ticker esatto, poi al nome esatto e infine al primo risultato proposto. Il terminale mostra il nome e il ticker selezionati. Usa il ticker completo di suffisso, quando disponibile, per specificare il mercato.
4. CoinMarketCap fornisce la variazione nelle ultime 24 ore. Per Yahoo Finance lo script legge l'ultimo prezzo della sessione regolare e calcola la variazione rispetto alla chiusura precedente con la formula `(prezzo - chiusura) / chiusura × 100`. La quotazione può essere ritardata oppure riferirsi all'ultima sessione disponibile.

## Errori e codici di uscita

| Codice | Significato |
| --- | --- |
| `0` | Quotazione stampata o guida visualizzata. |
| `1` | Asset non trovato oppure errore di accesso, avvio del browser o lettura della quotazione. |
| `2` | Nome o ticker mancante. |

Se il terminale segnala HTTP 429, riprova dopo qualche tempo. Il funzionamento dipende dalla pagina di CoinMarketCap e dagli endpoint pubblici di ricerca e del grafico di Yahoo Finance. Le modifiche a queste fonti possono richiedere un aggiornamento dello script.

[Documentazione Playwright](https://playwright.dev/docs/intro)
