# Changelog

## 0.4.1
- Demo-GIF in der Beschreibung

## 0.4.0
- **Navigator neu als Webview** – volle Kontrolle über Darstellung und Drag & Drop, Aussehen wie gewohnt (Codicons, Theme-Farben, Einrückungslinien)
- **Einfügelinie beim Ziehen**: zeigt, wo das Element landet
  - oberes / unteres Viertel einer Zeile → davor / danach
  - Mitte einer Zeile → *hinein* (Element wird hervorgehoben, zugeklappte Elemente klappen nach kurzer Zeit auf)
  - Linie unterhalb eines aufgeklappten Elements → wird erstes Kind
- **Mehrfachauswahl** mit `Cmd/Ctrl+Klick` und `Shift+Klick` – die Elemente werden gleichzeitig im Editor ausgewählt (Mehrfachcursor)
  - Umgekehrt: mehrere im Editor ausgewählte Elemente werden im Navigator markiert
  - Kopieren, Ausschneiden, Löschen, Falten und Ziehen wirken auf alle ausgewählten Elemente
  - Nach dem Verschieben bleiben alle verschobenen Elemente einzeln ausgewählt
- Tastatursteuerung im Navigator: Pfeiltasten, `Shift`+Pfeil, `Pos1`/`Ende`, `Enter`, `Leertaste` (falten), `Cmd/Ctrl+A`
- Neue Titelleisten-Befehle: „Baum einklappen“ / „Baum ausklappen“
- Fix: Drag & Drop funktioniert jetzt zuverlässig
- Entfernt: Einstellung `espressoNavi.dropPosition` (Position ergibt sich jetzt aus der Mausposition)

## 0.3.1
- Fix: Drag & Drop in der Seitenleiste hat nicht verschoben (Datenübergabe nutzt jetzt den View-eigenen MIME-Typ von VS Code)
- Fix: Schutz gegen Ziehen in sich selbst / ins eigene Kind funktioniert auch nach einem Neuaufbau des Baums

## 0.3.0
- **Drag & Drop**: Elemente in der Seitenleiste per Ziehen neu anordnen – der Quelltext wird entsprechend verschoben
  - Nach unten gezogen → hinter das Ziel, nach oben gezogen → vor das Ziel
  - Einrückung wird an die neue Position angepasst, ganze Zeilen werden sauber mitverschoben
  - Mehrfachauswahl (Cmd/Ctrl-Klick) wird gemeinsam verschoben
  - Ein Verschiebevorgang = ein Undo-Schritt (Cmd/Ctrl+Z)
  - Element aus der Seitenleiste in den Editor ziehen fügt dessen Code ein
- Neue Einstellung `espressoNavi.dropPosition` (`auto` | `before` | `after` | `inside`)

## 0.2.0
- Marketplace-Icon, Lizenz, Keywords, englische Beschreibung

## 0.1.1
- Eigene, farbige Icons je HTML-Tag-Gruppe (Container, Text, Listen, Tabellen, Links/Formulare, Medien, Meta)
- Einstellung `espressoNavi.colorIcons`

## 0.1.0
- Erste Version: verschachtelter Navigator, Auswahl ganzer Elemente, Auf-/Zuklappen im Editor
- Eingebauter Parser für PHP-Templates (HTML + PHP gemischt), XML, CSS/SCSS
