import type { AndroidConfig, ConfigPlugin } from 'expo/config-plugins';

type PropertiesItem = AndroidConfig.Properties.PropertiesItem;

declare const withRelaunchIntent: ConfigPlugin & {
  patchMainActivity(source: string): string;
  disableDelayedLoad(properties: PropertiesItem[]): PropertiesItem[];
};
export = withRelaunchIntent;
