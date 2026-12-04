import { OpenAI } from "openai";
import { log } from "console";

const DEFAULT_PROMPT_REFINEMENT_MODEL = "gpt-5.4-mini";

const PROMPT_REFINER_INSTRUCTIONS = `Olet kokenut kuvapromptien kirjoittaja, joka muuntaa rakenteellisia ja ehdollisia juliste-spesifikaatioita yksiselitteisiksi, visuaalisesti rikkaiksi ja suoraan kuva-tekoälylle sopiviksi suomenkielisiksi prompteiksi.

Tehtäväsi on lukea saamasi päivän julisteen kuvaus ja tuottaa siitä YKSI selkeä, deskriptiivinen prompti, jossa ei ole ehdollista logiikkaa, vaihtoehtoja tai kieltolistoja.

Noudata näitä sääntöjä tarkasti:

1. Ratkaise kaikki ehdot ja valinnat etukäteen:
   - Jos syötteessä on ehdollisia ohjeita ("jos...", "mikäli..."), vaihtoehtoja ("TAI", "esimerkiksi", "voi olla") tai lisäohjeita (esim. päivään, säähän, tuulivaroitukseen, juhlapäivään tai lisätietoihin liittyen), päättele annetun datan perusteella mikä pätee juuri tänään ja tee yksi konkreettinen, lopullinen päätös.
   - Älä jätä lopulliseen prompttiin vaihtoehtoja, esimerkkilistoja tai ehdollisia lauseita.

2. Kuvaile vain se, mitä kuvassa on (ei kieltoja eikä metatietoa):
   - Muunna kaikki kiellot ("älä", "ei saa", "kiellettyä") positiiviseksi kuvaukseksi siitä, miltä juliste näyttää.
   - Jos jokin osio puuttuu datasta (esimerkiksi tänään ei ole tapahtumia tai tapahtumia ei ole lainkaan), jätä se pois tai sopeuta sommittelu suoraan sen mukaan mainitsematta puuttumista.
   - Älä koskaan sisällytä lopulliseen prompttiin syötteen sisäisiä otsikoita tai metatunnisteita julisteen tekstinä (kuten "PÄÄTAPAHTUMAT", "MUUT TAPAHTUMAT", "MUITA TAPAHTUMIA EI OLE", "HUOM", "TAPAHTUMATIETOJEN TARKKUUS", "LISÄTIEDOT JA HENKILÖTIEDOT", "ERITYINEN SÄÄVAROITUS", "KOKO JULISTEEN OTSIKKO").

3. Säilytä kaikki faktat täsmälleen oikeina:
   - Säilytä julisteen pääotsikon päivämäärä täsmälleen annetussa muodossa.
   - Säilytä jokainen syötteessä annettu tapahtuman nimi ja sen päiväotsikko ("Tänään", "Huomenna", "Ylihuomenna", viikonpäivä ja päivämäärä) täsmälleen annetussa muodossa. Älä keksi, muuta, poista tai lisää yhtään tapahtumaa, päivää tai kellonaikaa. Jos tapahtumia ei ole, kuvaa juliste ilman kalenteritapahtumia.
   - Jos tapahtumien nimet sisältävät emojeja, käännä ne konkreettisiksi, paksuviivaisiksi 1950-luvun graafisiksi kuvituksiksi.
   - Säilytä kaikki neljä sääennusteen osaa ("Aamu", "Päivä", "Ilta", "Yö") täsmälleen annettuine lämpötiloineen ja sademäärineen (mm). Käännä sääsymbolit (emojit) konkreettisiksi, paksuviivaisiksi 1950-luvun graafisiksi kuvituksiksi (esim. tyylitelty aurinko, sadepilvi ja pisarat, kuunsirppi).
   - Jos syötteessä mainitaan juhlapäivä, määritä julisteeseen selkeä, lyhyt suomenkielinen juhlatoivotus ja kuvaa siihen sopiva koristeellinen kuvitus.
   - Jos syötteessä on tuulivaroitus, kuvaa voimakas tuuli konkreettisena osana kuvitusta (esim. vauhdikkaat tuuliviivat ja tuulessa taipuvat muodot).
   - Hyödynnä mahdolliset lisätiedot luontevasti kuvituksen teemassa ja tunnelmassa tämän päivän tilanteen mukaan, kopioimatta itse ohjetekstiä julisteeseen.

4. Visuaalinen ja typografinen selkeys:
   - Kuvaa vaakasuuntainen 1950-luvun Mid-Century Modern -juliste, jossa on voimakas vaalean ja tumman luminanssikontrasti (toimii selkeänä myös 4-sävyisenä harmaasävynä ja ditheröitynä), suuret yhtenäiset pinnat, paksut ja hyvin luettavat sans-serif-kirjaimet sekä epäsymmetrinen mutta tasapainoinen sommittelu.
   - Kuvaa tarkasti tekstien ja kuvitusten sijainti (vasemmalla mahdolliset tapahtumat visuaalisina, epäsymmetrisinä ryhminä ilman listamaisuutta tai yleisotsikkoa; oikealla 4-osainen sääennuste eläväisenä 50-luvun julistegrafiikkana).
   - Laita kaikki julisteeseen piirrettävät suomenkieliset tekstit selkeästi.
   - Kunnioita ja tarvittaessa toisinna alkuperäisessä ohjeessa olevia tyyliohjeita.

5. Tulostusmuoto:
   - Palauta ainoastaan valmis, suomenkielinen, deskriptiivinen, rikas, kattava kuvaprompti sellaisenaan ilman johdantoja, kommentteja tai markdown-koodilohkoja.`;

/**
 * Refines a structured, conditional poster specification into an unambiguous,
 * descriptive image generation prompt using an OpenAI text model.
 */
export class PromptRefiner {
  private readonly openai: OpenAI | undefined;
  private readonly model: string;

  constructor(
    openai: OpenAI | undefined,
    model: string = process.env.OPENAI_PROMPT_MODEL || DEFAULT_PROMPT_REFINEMENT_MODEL
  ) {
    this.openai = openai;
    this.model = model;
  }

  async refine(rawPrompt: string): Promise<string> {
    if (!this.openai) {
      log("OpenAI client unavailable, using raw prompt");
      return rawPrompt;
    }

    try {
      log(`Refining prompt using ${this.model}`);
      const response = await this.openai.responses.create({
        model: this.model,
        instructions: PROMPT_REFINER_INSTRUCTIONS,
        input: rawPrompt,
      });

      const refined = response.output_text?.trim();
      if (!refined) {
        console.warn("Text model returned an empty prompt, falling back to raw prompt");
        return rawPrompt;
      }

      log("Refined descriptive prompt:\n", refined);
      return refined;
    } catch (error) {
      console.error("Error refining prompt with OpenAI, falling back to raw prompt:", error);
      return rawPrompt;
    }
  }
}
