"use server";

import fs from "fs";
import path from "path";
import { getEvents } from "./calendar";
import { getCurrentWeather } from "./openmeteo";
import { todaysSpecialDayName } from "./specialDays";
import { log } from "console";
import { add, parseISO, format, formatDate } from "date-fns";
import { fi } from 'date-fns/locale';

const readableShortDateFormat = "cccc dd.MM."
const shortDateFormat = "dd.MM.yyyy"
const toReadableDate = (date: string) => {
  const asDate = parseISO(date);
  const formatted = formatDate(asDate, shortDateFormat);

  if (formatDate(new Date(), shortDateFormat) == formatted) {
    return "Tänään";
  }

  if (formatDate(add(new Date(), { days: 1 }), shortDateFormat) == formatted) {
    return "Huomenna";
  }

  if (formatDate(add(new Date(), { days: 2 }), shortDateFormat) == formatted) {
    return "Ylihuomenna";
  }

  return formatDate(asDate, readableShortDateFormat, { locale: fi });
}

const toTitle = (date: Date) => {
  const formatted = format(date, "cccc d. MMMM yyyy", { locale: fi });
  const capitalized = formatted.charAt(0).toUpperCase() + formatted.slice(1);
  return capitalized;
}

type NormalizedEvent = {
  label: string;
  title: string;
  isToday: boolean;
  date: Date;
};

const normalizeEvents = (events: any[]): NormalizedEvent[] => {
  return events
    .map(e => {
      const raw = e.start?.date || e.start?.dateTime || "";
      const date = parseISO(raw);
      const label = toReadableDate(raw);

      return {
        label,
        title: e.summary,
        isToday: label === "Tänään",
        date
      };
    })
    .filter(e => e.label && e.title && e.date);
};

const getDayPriority = (label: string) => {
  if (label === "Tänään") return 0;
  if (label === "Huomenna") return 1;
  if (label === "Ylihuomenna") return 2;
  return 3;
};

const groupEventsByDay = (events: NormalizedEvent[]) => {
  const groups: Record<string, NormalizedEvent[]> = {};

  for (const e of events) {
    if (!groups[e.label]) {
      groups[e.label] = [];
    }
    groups[e.label].push(e);
  }

  // Convert to array and sort
  return Object.entries(groups)
    .map(([label, items]) => {
      // Sort items within the same day by time
      const sortedItems = items.sort((a, b) => a.date.getTime() - b.date.getTime());

      return {
        label,
        items: sortedItems,
        date: sortedItems[0].date
      };
    })
    .sort((a, b) => {
      const priorityDiff = getDayPriority(a.label) - getDayPriority(b.label);
      if (priorityDiff !== 0) return priorityDiff;

      // Fallback: actual date
      return a.date.getTime() - b.date.getTime();
    });
};

const extractTodayEvents = (events: NormalizedEvent[]) => {
  return events.filter(e => e.isToday);
};

const buildEventDataBlock = (
  events: NormalizedEvent[],
  todayEvents: NormalizedEvent[]
) => {
  const groups = groupEventsByDay(events);

  const renderGroup = (label: string, items: NormalizedEvent[]) =>
    `${label}:\n${items.map(e => `- ${e.title}`).join("\n")}`;

  if (todayEvents.length > 0) {
    const otherGroups = groups.filter(g => g.label !== "Tänään");

    return `
    PÄÄTAPAHTUMAT:
    ${todayEvents.map(e => `- ${e.title}`).join("\n\t")}

    ${otherGroups.length == 0 ? "MUITA TAPAHTUMIA EI OLE\n" : ""}
    ${otherGroups.length > 0 ? "MUUT TAPAHTUMAT:\n" : ""}
    ${otherGroups.map(g => renderGroup(g.label, g.items)).join("\n\n")}
    `;
  }

  return `
    ${groups.map(g => renderGroup(g.label, g.items)).join("\n\n")}

    HUOM:
    - Yhtään tapahtumaa ei ole tänään
    - Kaikki tapahtumat ovat tulevia
  `;
};

const eventPrompt = (eventBlock: string, hasHero: boolean) => {
  const dataIntegrityRules = `
  TAPAHTUMATIETOJEN TARKKUUS (ERITTÄIN TÄRKEÄ):
  
  Alla luetellut tapahtumat muodostavat täydellisen ja lopullisen tapahtumadatan.
  
  Saa käyttää ainoastaan alla annettuja tapahtumia.
  
  Kiellettyä:
  - uusien tapahtumien keksiminen
  - uusien päivien keksiminen
  - esimerkkitapahtumien lisääminen
  - paikkamerkkitapahtumien lisääminen
  - ylimääräisten otsikoiden lisääminen
  - kuvitteellisten kalenterimerkintöjen lisääminen
  
  Jos jokin tapahtumaryhmä puuttuu datasta,
  älä näytä sitä lainkaan.
  
  Julisteessa ei saa esiintyä yhtään tapahtumanimeä,
  jota ei löydy tapahtumalistasta.
  `;

  const heroInstructions = hasHero
    ? `
    Kalenteritapahtumat näyttävä osio koostuu yhdestä tai useammasta päätapahtumasta (tänään) ja muista tapahtumista (tulevat).

    PÄÄTAPAHTUMIEN ESITYS:
    - Esitä päätapahtumat selkeästi suurimpana visuaalisena elementtinä
    - Sen tulee hallita sommittelua
    - Voit käyttää siihen liittyvää kuvitusta
    - Muut tapahtumat ovat selkeästi pienempiä

    MUIDEN TAPAHTUMIEN ESITYS:
    - Esitä muut tapahtumat pienempinä elementteinä
    - Tapahtumat on jo ryhmitelty päivän mukaan
    - Jokainen päivä on otsikko, jonka alla sen tapahtumat
    - Älä toista päivää jokaisen tapahtuman kohdalla
    - Merkitse tapahtumien päivä ja nimi selkeästi
    - Esitä vain tapahtumia, jota on listattu tapahtumadatan joukossa
    `
    : `
    Kalenteritapahtumat näyttävä osio koostuu joukosta tulevia tapahtumia.

    TAPAHTUMIEN ESITYS
    - Merkitse tapahtumien päivä ja nimi selkeästi
    - Tapahtumat on jo ryhmitelty päivän mukaan
    - Jokainen päivä on otsikko, jonka alla sen tapahtumat
    - Älä toista päivää jokaisen tapahtuman kohdalla
    - Yhtään tapahtumaa ei saa esittää suurena otsikkona tai pääelementtinä
    - Yksikään tapahtuman nimi ei saa olla merkittävästi suurempi kuin muut

    VISUAALINEN HIERARKIA:
    - Julisteen suurin elementti EI ole tapahtuma
    - Suurin elementti voi olla esimerkiksi:
      - päivämäärä (otsikko), TAI
      - abstrakti kuvitus, TAI
      - sääkuvitus
    - Älä käytä suurta typografista pääotsikkoa tapahtumille
    - Anna tilaa koko sommitelman muille elementeille

    TUNNELMA:
    - Tapahtumat ovat tulevia → luo odottava, kevyt tunnelma
    - Esitä tapahtumat ikään kuin tulevina muistutuksina, ei pääviestinä
    - Älä otsikoi tapahtumia yhteisellä otsikolla "Tapahtumat" tai "Tulevat tapahtumat", katsojalle on ilmankin selvää, että ne ovat tapahtumia.
  `;

  return `
    KALENTERITAPAHTUMAT:

    ${dataIntegrityRules}

    ${heroInstructions}

    Seuraavaksi listaan tapahtumat:

    ${eventBlock}

    VISUAALINEN SOMMITTELU (TÄRKEÄ):

    - Älä esitä tapahtumia perinteisenä listana tai bullet point -rakenteena
    - Vältä selkeää “rivi rivin alla” -asettelua
    
    - Saman päivän tapahtumat muodostavat visuaalisen ryhmän, EI listaa
    - Ryhmä voi olla esimerkiksi:
      - kompakti tekstiblokki
      - kaareva tai epäsymmetrinen sommitelma
      - elementtien ympärille aseteltu teksti
      - pieni klusteri, jossa elementit eivät ole täysin suorassa linjassa
    
    - Päiväotsikko voi olla:
      - hieman sivussa
      - kevyesti kallistettu
      - tai visuaalisesti irrotettu tapahtumista
    
    - Tapahtumien nimet voivat:
      - olla hieman eri kohdissa (ei täydellisesti linjassa)
      - seurata muotoa tai kuvitusta
      - olla osittain päällekkäin kuvituksen kanssa

    - Tapahtumiin ei koskaan liity kellonaikaa, ne ovat aina koko päivän mittaisia tapahtumia
    
    - Käytä Mid-Century Modern -julisteille tyypillistä rytmiä:
      - epäsäännöllinen mutta tasapainoinen sijoittelu
      - eri kokoisia elementtejä
      - ei täydellistä gridiä

    - Tämä EI ole käyttöliittymä, aikataulu tai lista
    - Tämä on kuvitettu juliste, jossa informaatio on sommiteltu visuaalisesti

    TYPOGRAFINEN HIERARKIA:
    - Päiväotsikko on pienempi ja kevyempi kuin tapahtumien nimet
    - Tapahtuman nimi on suurempi ja visuaalisesti vahvempi
    - Päivä toimii vain ryhmittävänä elementtinä

    SIJAINTI KOKONAISUUDESSA:
    - Sijoita tapahtumat julisteen vasemmalle puolelle
  `;
};

const readableWeather = async () => {
  const weather = await getCurrentWeather();

  // Define your gust threshold (e.g., 14 m/s or adjust to your preference)
  const GUST_WARNING_THRESHOLD = 14;
  const maxDailyWindGust = Math.max(
    weather.morning.gustSpeed,
    weather.day.gustSpeed,
    weather.evening.gustSpeed
  );
  const isWindy = maxDailyWindGust >= GUST_WARNING_THRESHOLD;

  // Optional extra warning instruction for the AI image generator prompt
  const windWarningInstruction = isWindy
    ? `\n    ERITYINEN SÄÄVAROITUS: Tänään on poikkeuksellisen tuulista (${maxDailyWindGust} m/s puuskissa)! Sisällytä julisteeseen visuaalinen elementti tai tunnelma voimakkaasta tuulesta (esim. taipuvia elementtejä tai tuulista grafiikkaa).\n`
    : "";

  return `
    SÄÄENNUSTE:
    - Ennuste on julisteen oikealla puolella
    - Sisältää tasan neljä osaa: Aamu, Päivä, Ilta, Yö
    - Jokaisessa:
      - sään symboli
      - lämpötila
      - sademäärä
    - Tiedot annetaan erikseen ja ne tulee esittää täsmälleen

    - Esitä nämä neljä osaa selkeästi erillisinä, mutta EI pakotetusti täydelliseen ruudukkoon
    - Ikonien tulee olla yksinkertaisia, paksuviivaisia ja tunnistettavia myös ditheröitynä
    - Vältä pieniä yksityiskohtia

    Näytä sääennusteen tiedot seuraavassa järjestyksessä:
    
    1. Aamu: sään symboli: ${weather.morning.symbol}, lämpötila: ${weather.morning.temperature} astetta, sademäärä: ${weather.morning.rain} mm
    2. Päivä: sään symboli: ${weather.day.symbol}, lämpötila: ${weather.day.temperature} astetta, sademäärä: ${weather.day.rain} mm
    3. Ilta: sään symboli: ${weather.evening.symbol}, lämpötila: ${weather.evening.temperature} astetta, sademäärä: ${weather.evening.rain} mm
    4. Yö: sään symboli: ${weather.night.symbol}, lämpötila: ${weather.night.temperature} astetta, sademäärä: ${weather.night.rain} mm

    Esitä sää selkeästi ikään kuin osana 50-luvun mainosta lämpötilojen ja symbolien kera.
    Tee symboleista elävän ja leikkisän näköisiä, ei vain tiukkaa infografiikkaa.
    Sademäärän ja lämpötilan on oltava helposti luettavissa.
    ${windWarningInstruction}
  `
}

const specialDayPrompt = (special: string | undefined) => {
  if (!special) return "";
  return "Tänään on " + special + ", joka on erityinen juhlapäivä. Lisää siihen liittyvä juhlatoivotus johonkin päin julistetta.";
}

const formatPromptAddition = (addition: string): string => {
  const trimmed = addition.trim();
  if (!trimmed) return "";

  const firstLine = trimmed.split("\n")[0].trim();
  const hasHeader =
    /^[A-Za-zÄÖÅäöå0-9_ /()#-]+:$/.test(firstLine) ||
    firstLine.startsWith("#");

  if (hasHeader) {
    return trimmed;
  }

  return `LISÄTIEDOT JA HENKILÖTIEDOT:\n${trimmed}`;
};

const indent = (text: string, spaces: number = 4) =>
  text
    .split("\n")
    .map(line => (line.trim() ? " ".repeat(spaces) + line : ""))
    .join("\n");

const getPromptAddition = (): string => {
  // 1. Check environment variables (.env / .env.local)
  const envValue =
    process.env.PROMPT_ADDITION ||
    process.env.ADDITIONAL_PROMPT ||
    process.env.PROMPT_EXTRA ||
    process.env.EXTRA_PROMPT ||
    process.env.PERSONAL_INFO;

  let textFromEnv = "";
  if (envValue && envValue.trim()) {
    const trimmed = envValue.trim();
    // If the value points to an existing file, read it
    try {
      const resolvedPath = path.isAbsolute(trimmed)
        ? trimmed
        : path.resolve(process.cwd(), trimmed);
      if (fs.existsSync(resolvedPath) && fs.statSync(resolvedPath).isFile()) {
        textFromEnv = fs.readFileSync(resolvedPath, "utf-8").trim();
      }
    } catch {}

    if (!textFromEnv) {
      textFromEnv = trimmed.replace(/\\n/g, "\n");
    }
  }

  // 2. Check hidden .env-style prompt files in the project root
  let textFromFile = "";
  const candidateFiles = [
    path.resolve(process.cwd(), ".env.prompt"),
    path.resolve(process.cwd(), ".env.local.prompt"),
    path.resolve(process.cwd(), ".env.personal"),
  ];

  for (const filePath of candidateFiles) {
    try {
      if (fs.existsSync(filePath) && fs.statSync(filePath).isFile()) {
        const content = fs.readFileSync(filePath, "utf-8").trim();
        if (content) {
          textFromFile = content;
          break;
        }
      }
    } catch {}
  }

  const combined = textFromEnv || textFromFile;
  if (!combined) return "";

  return formatPromptAddition(combined);
};

export const generatePrompt = async () => {
  log("Generating prompt");
  const rawEvents = await getEvents();

  var eventsSection = "Juliste ei sisällä mitään tapahtumatietoja, koska kalenterissa ei ole yhtään tapahtumaa.";
  if (rawEvents.length > 0) {
    const normalized = normalizeEvents(rawEvents);
    const todayEvents = extractTodayEvents(normalized);

    const eventBlock = buildEventDataBlock(normalized, todayEvents);
    eventsSection = eventPrompt(eventBlock, todayEvents.length > 0);
  }

  const weather = await readableWeather();
  const specialDay = await todaysSpecialDayName();
  const promptAddition = getPromptAddition();

  const prompt = `
    Luo vaakasuuntainen, posterimainen infograafinen näkymä 1950-luvun Mid-Century Modern -tyylissä.
    Tämä kuva tullaan muuntamaan 2-bittiseksi (4 sävyä) harmaasävykuvaksi ja ditheröimään, joten:
    - Kaikkien elementtien tulee toimia selkeinä myös ilman värejä
    - Käytä voimakasta vaalean ja tumman kontrastia (luminanssikontrasti)
    - Vältä hienovaraisia sävyeroja ja ohuita yksityiskohtia
    - Suosi selkeitä siluetteja ja suuria yhtenäisiä pintoja
    - Kaikkien tekstien tulee olla erittäin helposti luettavissa myös matalalla resoluutiolla

    TYYLI:
    - Tärkeimpänä Mid-Century Modern, inspiroitunut 1950-luvun julisteista ja mainosgrafiikasta
    - Geometriset muodot, orgaaniset muodot, biomorphiset muodot ja atomic age tai googie -henkiset elementit
    - Kuvituksellinen ote: tämä EI ole moderni dashboard tai UI, vaan kuvitettu juliste

    KOKONAISUUDEN SOMMITTELU:
    - Epäsymmetrinen mutta tasapainoinen

    ${eventsSection}
${promptAddition ? `\n${indent(promptAddition, 4)}\n` : ""}
    TEKSTI JA KIELI:
    - Kaikki teksti suomeksi
    - Käytä selkeitä sans-serif-tyylisiä kirjaimia
    - Vältä ohuita viivoja ja liian koristeellisia fontteja
    - Hyödynnä typografista kontrastia (koko, paino, asettelu)
    - Teksti voi mennä osittain kuvien päälle (overlay)
    
    KOKO JULISTEEN OTSIKKO:
    "${toTitle(new Date())}"

    ${specialDayPrompt(specialDay)}

    ${weather}

    TEEMA JA KORISTELU:

    Koristeellinen kuvitus saa ottaa inspiraatiota
    viikonpäivästä ${rawEvents.length > 0 ? ", kalenterin tapahtumista" : ""} ${specialDay ? ", juhlapäivästä" : ""} ja sääennusteesta.

    Kuvitus ei kuitenkaan saa sisältää:

    - uusia tapahtumia
    - uusia päiväotsikoita
    - uusia päivämääriä
    - uusia kalenterimerkintöjä
    - uusia tekstisisältöjä

    Koristeellinen kuvitus on visuaalista, ei informatiivista.

    TAVOITE:
    - Selkeä ja visuaalisesti kiinnostava 1950-luvun juliste, joka toimii nelivärisenä.
  `;

  log("Created the following prompt:\n", prompt);

  return prompt;
};
