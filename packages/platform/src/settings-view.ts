import type { LinuxSettingsInput } from './linux/linux-settings'
import type { PlatformSettingsView } from './common/platform-settings'
import { settingsView as settingsViewImpl } from '#platform-impl'

export type PlatformSettingsInput = LinuxSettingsInput

/** Neutral entry point for the host settings UI. The build-selected OS
 *  implementation decides whether a view exists, so app code never detects an
 *  operating system to decide what to show. */
export function platformSettingsView(input: PlatformSettingsInput = {}): PlatformSettingsView {
  return settingsViewImpl(input)
}
