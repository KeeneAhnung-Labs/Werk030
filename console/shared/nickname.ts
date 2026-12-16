// The Berlin name a person gets on public pull requests (FBR-45): GitHub shows the nickname, the console
// shows who it is. Same joke as the authors in this repo's own git log.
const NAMES: Array<[first: string[], last: string[]]> = [
  [['Atze', 'Alex', 'Andi'], ['Altbau', 'Abendbrot', 'Alexanderplatz', 'Aufzugstörung']],
  [['Bolle', 'Benni', 'Billie'], ['Bulette', 'Bordstein', 'Bürgeramt', 'Brandmauer', 'Baustelle']],
  [['Conny', 'Charlie'], ['Currywurst', 'City-Klo', 'Curryketchup']],
  [['Dodo', 'Dani'], ['Döner', 'Dachgeschoss', 'Doppeldecker', 'Dauerbaustelle']],
  [['Ecki', 'Eddi'], ['Eckkneipe', 'Eisbein', 'Ersatzverkehr', 'Endstation']],
  [['Gabi', 'Gerry'], ['Görli', 'Gleisdreieck', 'Gurkenglas', 'Grillwalker']],
  [['Hanni', 'Harper'], ['Hinterhof', 'Hasenheide', 'Hausmeister', 'Hermannplatz']],
  [['Keule', 'Kiki', 'Kim'], ['Kiez', 'Kotti', 'Kohlenkeller', 'Kleingarten', 'Kneipe']],
  [['Micha', 'Maxi', 'Mika'], ['Mauerpark', 'Mietendeckel', 'Müggelsee', 'Mettigel', 'Molle']],
  [['Nicki', 'Noa'], ['Nachtbus', 'Nollendorfplatz', 'Nieselregen']],
  [['Pat', 'Pauli'], ['Pfandflasche', 'Plattenbau', 'Pfannkuchen', 'Parkplatzsuche']],
  [['Robin', 'Ricky'], ['Ringbahn', 'Rollkoffer', 'Rixdorf', 'Rolltreppe']],
  [['Sascha', 'Sunny', 'Sam'], ['Späti', 'Schrippe', 'Spreewasser', 'Stulle', 'Schienenersatz']],
  [['Toni', 'Teddy'], ['Tempelhof', 'Teufelsberg', 'Tresen', 'Türsteher']],
  [['Uli', 'Uke'], ['U-Bahnhof', 'Umleitung', 'Untermiete']],
  [['Wolle', 'Wim'], ['Wannsee', 'Warteschlange', 'Waschsalon', 'Wedding']],
]
const ALL = NAMES.flatMap(([firsts, lasts]) => firsts.flatMap((f) => lasts.map((l) => `${f} ${l}`)))

/** Always the same name for the same person, and nothing about the person in it: principal ids are random. */
// shortcut: two people can share a name, and editing the list renames people; the run id in the PR settles who it was
export function berlinName(principalId: string): string {
  return ALL[parseInt(principalId.slice(0, 8), 16) % ALL.length]!
}
