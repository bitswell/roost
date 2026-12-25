import { app, BrowserWindow, Menu, Tray, nativeImage } from 'electron'

// A bird on a perch, 18pt at 1x and 2x. Embedded so the icon needs no packaged asset path.
const ICON_1X =
  'iVBORw0KGgoAAAANSUhEUgAAABIAAAASCAYAAABWzo5XAAABUUlEQVR4nJ3UvUodURQF4E/vVSzUSBoFEQsLm7QKiSCxEkRsbOzFRvANbHwA3yHBpxDESjBVCisRbFIEC0Vt1Jv7Fw7sI8M4iXoXbGbOPvvvrFlneD/6wnpGX6lAf69FMkYL6xfFahXjpqA6BuP5Ecfo4AzzEVfPubVSctmXcYKf2EQXV5hUqLaIZeyiFcXamMUXTKGJBRzFRE8YxwX28U04UodTzESDPTTC3w1rl9ap6XY0Ssc3jPPCuIeF4GbBcrE/eMCWChxWdOuUfN0olPwbkTeYic7kpoBH7OC3f6MTib8KXKYGz1jFXLwfxGYjjtQKy5wlgkdeU/gQJuLrdCvsEp9DHllfyf57Z1bwFdO4Cx2laSuRx1vDp+Agi/E29urhT8f8gIHCh0j7N/ieEsYqNPJeW0rd7rFemOittzpPdI0fb8x5HZnsxEtP/5cs4L+R7W7YYOaSYgAAAABJRU5ErkJggg=='
const ICON_2X =
  'iVBORw0KGgoAAAANSUhEUgAAACQAAAAkCAYAAADhAJiYAAACtElEQVR4nO2WO4sUQRSFv64ZF3yjoogIJhqJoIkiggpiYGpiICgGZoZGgvofDEUUE0FB2E1kEx8giOz6QNlNDBQVFMX3Ij5mekZKzl0vPd2zbY/uTLAHqruqurrq1D333iqYwxw6kKj0HTUguHaivr4guPpSYJlrJ/0iswcYBl4D74E7wBFHKplNMkeBdkE5q3H1bqRCRX0TV+ICEbvd4h+AG6o3ge+qn9DYukqtiFwZUombJIvYfw1oAVPAVvUfE5GfIhYl3JA3ue3qAPAOuO6IpQWEU01q7cUiGXffEAmzWiSRp8Ry4D7wCLgNPADGgZc28KB+PulIeo29E66Sc14FJiXLR+A5cEukTLIvwM0cP2q5+lfgMrALmGeEtmnnccBdtb1VDJHwmy4OW6Y0RXpYhpifJ91KaW67i+/TwJC+rwBG3aQNTZxqty0nZdYSTVc3p76Y4wrTuStKsRB44RazCceA7cAltX9kzF2ljGmDdUnUEV0miWndzOys7fqrkojzfQLOy6HNEB0wB0aO6a0WS0umbFfMUxZl0XF3KAgoiMDfCE67CTdJ6r41ekjztvACpYeajJBLxgjZx2fOP+KP93QeTWV2WwVxnSUukrvCpNjpND8DLFL/eEEElfWdWD4Da53VZmQfsR54COxzRANw3KX9vyVkETua2XwpDLkkZWSC7jKPK5Ayi0aH3iLL+HtSafhdBL03Aa+cwzdcUsxLhD7BHq5iHbroG/Reo5M8a4m0gNyEQj2bXv4JgqvvBS7oMM06+ltgBDjkjp1aVYuEbgmLP6Ts6hGjcB2wWv/F9PDEJVi7N6UlOcw0btaR2CNI/83AKSWwspfw4MZ56crAB8I54IqpEBTuT3s8xds9lo1GZqBQ1/sbsL+CZL0gK9nkoBkomX6UDPv/hYEN+zlQBr8AGedFG8ILkKIAAAAASUVORK5CYII='

let tray: Tray | null = null

const show = (getWindow: () => BrowserWindow | null | undefined) => {
  const window = getWindow()
  if (!window || window.isDestroyed()) return
  if (window.isMinimized()) window.restore()
  window.show()
  window.focus()
}

/** Shows a menu bar (tray) icon for as long as the app is running. */
export const createTrayIcon = (getWindow: () => BrowserWindow | null | undefined): void => {
  if (tray) return
  const icon = nativeImage.createEmpty()
  icon.addRepresentation({ scaleFactor: 1, width: 18, height: 18, buffer: Buffer.from(ICON_1X, 'base64') })
  icon.addRepresentation({ scaleFactor: 2, width: 18, height: 18, buffer: Buffer.from(ICON_2X, 'base64') })
  // A template image lets macOS tint the icon for light and dark menu bars.
  icon.setTemplateImage(true)

  tray = new Tray(icon)
  tray.setToolTip('Roost is running')
  tray.setContextMenu(
    Menu.buildFromTemplate([
      { label: 'Roost is running', enabled: false },
      { type: 'separator' },
      { label: 'Show Roost', click: () => show(getWindow) },
      { label: 'Quit Roost', click: () => app.quit() },
    ])
  )
}
