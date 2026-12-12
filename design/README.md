# HubStage: design final pentru implementare

HubStage este back-office-ul organizatorului de evenimente din România. Aduce vânzările de bilete de pe **iaBilet, Eventim, Entertix și Roticket** într-un singur loc. Din ele calculează **declarațiile** (UCMR-ADA, CREDIDAM, UPFR, timbru muzical, impozit pe spectacole, Crucea Roșie, TVA). Mai verifică **deconturile** platformelor, are un **simulator** de prag de rentabilitate și generează o **chitanță publică** pentru fani („unde merg cei 200 de lei ai tăi”).

Folderul conține prototipul vizual final, în HTML/CSS/JS static. **Este referința de design, nu codul de producție.** Datele sunt fictive și scrise direct în pagini (evenimentul demo e „Best of Vienna”, Sala Palatului, 16.12.2026). Pentru implementare, păstrați aspectul și comportamentul. Arhitectura (framework, backend, bază de date) o alegeți voi.

## Conținutul folderului

```
design/            prototipul: deschide design/login.html în browser (dublu-click, fără server)
  assets/app.css   stilurile comune ale aplicației (variabile de culoare, butoane, panouri, tabele, tag-uri)
  assets/accent.js culoarea evenimentului curent (vezi „Culoarea pe eveniment”)
  assets/brand.js  logo-ul HubStage și favicon-ul care își schimbă culoarea
  assets/login.css panoul de login
  assets/login.js  formularul de login, ciclul de culori și utilitarul pentru animația de pe canvas
  assets/afise.js  cele 5 evenimente demo, cu afișe desenate în CSS (pentru listă și „Eveniment nou”)
capturi/           PNG-uri cu fiecare ecran, ca referință rapidă
logo/              logo-ul pe fundal închis și deschis, favicon 512×512, logo.html (sursa logo-ului)
```

## Ecrane și flux

`login` → `evenimente` → click pe un eveniment → `tablou`, iar de acolo meniul de sus duce la celelalte pagini.

| Fișier | Ecran | Ce face |
|---|---|---|
| `login.html` | Intră în cont | Formular în stânga. În dreapta, o animație cu valuri de linii a căror culoare trece lin prin culorile de eveniment. |
| `evenimente.html` | Evenimente | Indicatori pentru toate evenimentele, carduri de eveniment (fiecare în culoarea lui, cu afiș, procent vândut, încasări, platforme, probleme), cardul „Adaugă eveniment” și tabelul cu evenimentele trecute. |
| `eveniment-nou.html` | Eveniment nou | Pasul 1 din 4. Afișul, culorile **extrase din afiș** (cu cea recomandată), culoare personalizată, verificare de contrast și previzualizare live. Detaliile sunt precompletate din afiș. |
| `tablou.html` | Tablou | Indicatori, vânzări pe zile pe platforme, harta sălii loc cu loc, tabelul platformelor, lista „De rezolvat”, ultimele vânzări. |
| `rapoarte.html` | Rapoarte | Zona de încărcare pentru rapoartele platformelor (PDF/XLS/capturi), câmpurile extrase și istoricul. |
| `declaratii.html` | Declarații | Împărțirea încasărilor, calendarul termenelor, tabelul declarațiilor cu calculul și împărțirea pe platforme. |
| `decont.html` | Decont | Comparația dintre ce trebuia virat și ce s-a virat, pe platforme. Diferența la Entertix e evidențiată, cu un email de reclamație gata scris. |
| `simulator.html` | Simulator | Glisoare pentru costuri, prag de rentabilitate, grafic de profit, categorii de preț. |
| `chitanta.html` | Chitanță | Bonul public „Unde merg cei 200 de lei ai tăi”, plus formatele story 9:16 și postare 1:1. |

## Sistemul vizual

- **Fonturi** (Google Fonts):
  - **Big Shoulders Display** 900 pentru titluri și cifre mari;
  - **Figtree** pentru interfață;
  - **Courier Prime** doar pentru bonul din Chitanță.
- **Culori de bază** (în `:root` din `app.css`):

  | Variabilă | Valoare | Rol |
  |---|---|---|
  | `--bg` | `#120E16` | fundal |
  | `--s1` / `--s2` | `#1B1621` / `#231C2A` | suprafețe |
  | `--l` | `#2E2735` | linii |
  | `--t` | `#F3EEF5` | text |
  | `--m` | `#9C92A6` | text secundar |
  | `--d` | `#635A6C` | text estompat |
  | `--accent` | `#7B5CFF` | culoarea evenimentului; implicit ultraviolet |
  | `--bad` | `#FF5C6C` | alerte și erori; **fixă** |

  Alertele nu iau culoarea evenimentului, altfel la un eveniment roșu sau albastru o eroare n-ar mai arăta a eroare.
- **Culorile platformelor:**
  - **iaBilet:** culoarea evenimentului;
  - **Eventim:** `#7CC8FF`;
  - **Entertix:** `#FFB86B`;
  - **Roticket:** `#5FE0B5`.
- **Componente:**
  - **butoane:** 32px înălțime, colțuri de 7px, greutate 500;
  - **panouri:** colțuri de 12px, cu antet separat de o linie;
  - **tag-uri:** colțuri de 5px, cu un punct colorat;
  - **conținut:** pe toată lățimea ecranului;
  - **cifre:** `tabular-nums`;
  - **fără** gradienți decorativi.
- Nuanțele derivate din accent se calculează cu `color-mix(in srgb, var(--accent) X%, …)`, deci toată interfața se recolorează schimbând o singură variabilă.

## Culoarea pe eveniment (funcționalitate de bază)

Fiecare eveniment are culoarea lui principală, luată din afiș sau aleasă manual. **Implicit este `#7B5CFF`.**

- `assets/accent.js` citește evenimentul curent din `localStorage["hubstage.event"]`, un JSON `{id, name, meta, accent}`. Acceptă și parametrul de URL `?accent=12A877`, pentru test.
- Scriptul setează `--accent` pe `<html>` și scrie numele evenimentului în capsula din dreapta sus.
- În producție, culoarea va fi un câmp al evenimentului în baza de date, iar `--accent` se setează la încărcarea paginii evenimentului.
- **Extragerea din afiș** se află în `eveniment-nou.html`, funcțiile `usable`, `recommend` și extragerea pe canvas:
  1. imaginea se micșorează la 72×72;
  2. culorile se grupează pe 4 biți pe canal;
  3. se păstrează doar culorile distincte (distanță peste 60);
  4. sunt ordonate după cât din afiș acoperă.
- O culoare e **utilizabilă** ca accent dacă îndeplinește toate trei condițiile:
  - contrast față de `#120E16` de cel puțin 3;
  - contrast față de alb de cel puțin 2;
  - saturație peste 0,25.
- Se recomandă prima culoare utilizabilă din listă. Cele neutilizabile apar dezactivate.

## Logo și favicon

- **Logo „Treapta”:** „HUB” stă pe rând, iar „STAGE” e urcat pe o treaptă colorată cu `--accent`.
  - E scris în Big Shoulders Display 900, iar treapta e desenată în CSS cu `::after`. Detaliile sunt în `assets/brand.js` și `logo/logo.html`.
  - Markup: `<div class="logo">HUB<span class="st">STAGE</span></div>`.
  - Folosește `text-box: trim-both cap alphabetic`, adică Chrome 133+ sau Safari 18.2+. Pentru browserele mai vechi, poziționați treapta cu valori fixe.
- **Favicon:** „HS” pe pătrat închis, cu treapta sub „S” în culoarea evenimentului.
  - Se generează pe un canvas de 64×64 și se actualizează când se schimbă `--accent`, inclusiv în timpul animației de la login.
  - Ca favicon static de rezervă, folosiți `logo/hubstage-favicon-512.png`.

## Animația de la login

Se află în `login.html` (desenul) și `assets/login.js` (ciclul de culori).

- **Culorile, în ordine:**
  1. `#7B5CFF` ultraviolet
  2. `#3D6BFF` cobalt
  3. `#00B3C7` turcoaz
  4. `#12A877` verde
  5. `#FF6B1A` portocaliu
  6. `#F2384A` roșu
  7. `#FF4F8B` roz
- **Ritm:** fiecare culoare stă 4 s, apoi trece în 2,6 s spre următoarea. Trecerea pornește și se oprește lin (easing cosinus).
- **Interpolarea se face în OKLab**, ca trecerea să meargă direct de la o culoare la alta, fără nuanțe intermediare și cu aceeași viteză aparentă la toate culorile.
- **Valurile** sunt 46 de linii care formează un mănunchi: `y = centru(x,t) + lățime(x,t) · (o + 0,25·o·(1−o²)·sin(…))`, cu `o` între −1 și 1.
  - Formula garantează că liniile **nu se încrucișează niciodată** și că cele două linii exterioare rămân limita undei. A fost verificată numeric.
- **Siguranță la refresh:** timpul scurs e limitat la minimum 0, iar bucla e într-un `try/finally`. Fără asta, animația se bloca uneori pe ultraviolet după refresh.
- `prefers-reduced-motion` este respectat: animația rămâne pe un singur cadru.

## Reguli de calcul folosite în demo (de verificat cu un contabil)

| Ce se calculează | Regula din demo |
|---|---|
| TVA | 21% inclus în preț, deci `brut × 21/121` |
| Bază pentru drepturi (fără TVA) | 762.440 → 630.116 lei |
| UCMR-ADA | 7% din bază |
| Timbru muzical | 5% din bază |
| Impozit pe spectacole | 2% din bază |
| CREDIDAM | 1,5% din bază |
| UPFR | 1,5% din bază |
| Crucea Roșie | 1 leu pe bilet |
| Comision platformă (în Chitanță) | 6% |

Chitanța publică împarte biletul așa: 32% taxe și drepturi, 6% comision de platformă, 62% ajung la scenă.

Cotele și termenele trebuie făcute configurabile („Editează regulile de calcul”), nu scrise direct în cod.

## Ce e simulat și trebuie construit

- **Autentificare:** formularul și butonul Google doar duc la `evenimente.html`.
- **Importul rapoartelor:** citirea PDF/XLS/capturilor de la platforme (OCR sau extragere asistată de AI) și potrivirea lor pe eveniment.
- **Datele din Tablou, Declarații și Decont:** acum sunt ale evenimentului demo, indiferent ce eveniment alegi. Se schimbă doar culoarea și numele din antet.
- **Documente:** generarea declarațiilor (PDF sau pachetul ZIP) și a emailului de reclamație pentru decont.
- **Chitanța:** exportul imaginilor (story și postare) și linkul public.
- **Prototipul folosește `localStorage`** pentru evenimentul curent. În producție, acesta va fi în URL (de exemplu `/evenimente/:id/tablou`) și în baza de date.
