const words = (list: string): ReadonlySet<string> => new Set(list.trim().split(/\s+/))

/** Words that join a name together. Leaving them out, or adding one, changes nothing: "Pirates Caribbean". */
export const LINK_WORDS = words(`
  the a an of and in on at to for de la le el del di da du des les von van der
`)

/**
 * Words too common in answers to point to one on their own (ADR-0033): most are in 7 or more different answers in
 * the bank, plus first names and the places that turn up in other names. With only these, the player is asked for another word instead of being shown an
 * answer they may not have meant.
 */
export const COMMON_WORDS = words(`
  all american animal another away baby back bad bank battle bay beach beautiful being best big black blue book boy
  bridge british brown building call castle cathedral cave center central centre christmas church city club coast
  come corporation county daily dam dance dark day desert down earth east eastern empire everything exchange fire
  first forever french game girl girls golden good got grand gran great greater greatest green group hall heart
  high history home hotel house international island islands just kingdom know lady lake last league legend life
  light like little live loch long look lord lost lough love magazine magic mario mile movie more mount mountain
  museum music national natural never new night north northern open over palace park part party place plaza pokemon
  prince princess queen king red republic right river road rock royal saint school science secret show song south
  southern sports square stadium star state states station stock story street super sweet take that theatre this
  three time times tour tower town train trench tunnel two under union united university upper want wars war water
  way west western what when white wild will with world yellow york young your you

  africa african america asia asian australia australian brazil britain california canada canadian chicago china
  chinese dutch england english europe european france german germany india indian ireland irish italian italy japan
  japanese london madrid mexico paris russia russian scotland scottish shanghai spain spanish texas tokyo turkish
  wales washington

  adam alan albert alex alexander andrew andy anna anne anthony arthur ben benjamin bill billy bob bobby brian bruce
  carl carlos catherine charles charlie charlotte chris christian christopher daniel dave david diego edward
  elizabeth emily emma eric ernest francis francisco frank fred frederick gary george gordon graham harry helen
  henry howard hugh ian isaac jack jackie jackson jacob james jane jason jean jennifer jerry jessica jim jimmy joe
  johann john johnny jose joseph juan julia julian justin karl kate katie keith kevin kim larry laura lee leonard
  lewis louis lucas luis luke marc maria marie mark martin mary matt matthew michael michelle miguel mike nicholas
  nick oliver oscar patrick paul pedro peter philip ralph ray raymond richard robert roberto roger ronald ross roy
  ryan samuel sara sarah scott sean simon sophie stephen steve steven stewart stuart susan taylor terry thomas tim
  tom tony victor victoria vincent walter wayne will william
`)

/** What an answer is, not which one: a player adds them to be clear. "Toy Story 2 film", "fear of heights". */
export const KIND_WORDS = words(`
  movie movies film films song album book novel show series tv programme game videogame band musical fear
`)
