import { describe, expect, it } from "vitest";
import { buildRelayScript, RELAY_TITLE_MARKER } from "./relay-script";
import { parseRelayToken, relaySettingKey, sanitizeRelayCode } from "./relay-token";

const USER = "3f2b8a1c-1d2e-4f5a-9b8c-7d6e5f4a3b2c";

describe("parseRelayToken", () => {
  it("splits a bearer key into user id and secret", () => {
    expect(parseRelayToken(`Bearer ${USER}.abcdefghijklmnopqrstuvwxyz_-12`)).toEqual({ userId: USER, secret: "abcdefghijklmnopqrstuvwxyz_-12" });
  });

  it("rejects missing, malformed or short keys", () => {
    expect(parseRelayToken(null)).toBeNull();
    expect(parseRelayToken(`${USER}.abcdefghijklmnopqrstuvwxyz`)).toBeNull();
    expect(parseRelayToken("Bearer not-a-uuid.abcdefghijklmnopqrstuvwxyz")).toBeNull();
    expect(parseRelayToken(`Bearer ${USER}.short`)).toBeNull();
  });

  it("keys the setting by user", () => {
    expect(relaySettingKey(USER)).toBe(`scanRelay.${USER}`);
  });
});

describe("sanitizeRelayCode", () => {
  it("keeps barcodes and GS1 strings", () => {
    expect(sanitizeRelayCode(" 7793569000552\r\n")).toBe("7793569000552");
    expect(sanitizeRelayCode("0107790440542910\u001d17270600")).toBe("0107790440542910\u001d17270600");
  });

  it("rejects non-strings, too short/long and other control characters", () => {
    expect(sanitizeRelayCode(123)).toBeNull();
    expect(sanitizeRelayCode("12")).toBeNull();
    expect(sanitizeRelayCode("1".repeat(81))).toBeNull();
    expect(sanitizeRelayCode("1234\u0007567")).toBeNull();
  });
});

describe("buildRelayScript", () => {
  it("embeds url, key, window title and the menu marker, escaping quotes", () => {
    const script = buildRelayScript({ url: "https://app.example/api/scan-relay", token: `${USER}.secret`, appTitle: 'Farmacia "X"' });
    expect(script).toContain('URL := "https://app.example/api/scan-relay"');
    expect(script).toContain(`CLAVE := "${USER}.secret"`);
    expect(script).toContain('TITULO_APP := "Farmacia ""X"""');
    expect(script).toContain(`MARCA_MENU := "${RELAY_TITLE_MARKER}"`);
    expect(script).toContain("#Requires AutoHotkey v2.0");
  });
});
