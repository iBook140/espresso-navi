# Veröffentlichen – Schritt für Schritt

## A) VS Code Marketplace

### 1. Publisher anlegen (einmalig)
1. https://marketplace.visualstudio.com/manage öffnen, mit dem Microsoft-Konto anmelden.
2. **Create publisher**
   - **ID:** `rs-design` (muss exakt `"publisher"` in der `package.json` entsprechen – falls vergeben, ID dort anpassen)
   - **Name:** z. B. `RS Design`
   - optional Website, Logo, Support-E-Mail

### 2a. Hochladen per Web (ohne Token – am einfachsten)
```bash
npm run package
```
→ erzeugt `espresso-navi-<version>.vsix`.
Im Marketplace-Manage: **New extension → Visual Studio Code** → `.vsix` hochladen.
Nach der automatischen Prüfung (meist wenige Minuten) ist die Erweiterung online.

Updates: Version in `package.json` erhöhen, `CHANGELOG.md` ergänzen, neu packen, bei der Erweiterung **… → Update** wählen.

### 2b. Hochladen per Kommandozeile (mit Token)
1. https://dev.azure.com öffnen → Organisation anlegen (Name beliebig).
2. Rechts oben **User settings → Personal access tokens → New Token**
   - **Organization:** *All accessible organizations*
   - **Scopes:** *Custom defined* → **Show all scopes** → **Marketplace → Manage**
   - Ablaufdatum wählen (max. 1 Jahr), Token sicher speichern.
3. Einmalig anmelden und veröffentlichen:
```bash
npx vsce login rs-design      # Token einfügen
npm run publish               # aktuelle Version veröffentlichen
npx vsce publish patch --allow-missing-repository   # Version +0.0.1 und veröffentlichen
```

## B) Open VSX (optional – für VSCodium, Cursor, Windsurf …)
1. https://open-vsx.org → mit GitHub anmelden, Eclipse-Konto verknüpfen und **Publisher Agreement** unterschreiben.
2. Im Profil **Access Token** erzeugen.
3. Namespace anlegen und veröffentlichen:
```bash
npx ovsx create-namespace rs-design -p <TOKEN>
npx ovsx publish espresso-navi-<version>.vsix -p <TOKEN>
```

## Checkliste vor jedem Release
- [ ] Version in `package.json` erhöht
- [ ] `CHANGELOG.md` ergänzt
- [ ] `npm run compile` ohne Fehler, Erweiterung lokal getestet (`F5`)
- [ ] optional: GitHub-Repo anlegen und `"repository"` in der `package.json` eintragen
      (dann `--allow-missing-repository` in den Scripts entfernen)
- [ ] optional: Screenshot/GIF in die README (Bilder per **https**-URL einbinden)
