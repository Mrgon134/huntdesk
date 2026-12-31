import { VIKEY_SIGNUP_URL } from "@/lib/product";

export function VikeyLink() {
  return (
    <a className="hd-vikey-link" href={VIKEY_SIGNUP_URL} target="_blank" rel="noopener">
      Belum punya key? Daftar di Vikey · No key yet? Get one at Vikey
    </a>
  );
}
