type LottieShape = Record<string, unknown>;

function circleLayer(color: [number, number, number], size: number): LottieShape {
  return {
    ddd: 0,
    ind: 1,
    ty: 4,
    nm: "ring",
    sr: 1,
    ks: {
      o: { a: 0, k: 100 },
      r: { a: 1, k: [{ t: 0, s: [0] }, { t: 60, s: [360] }] },
      p: { a: 0, k: [60, 60, 0] },
      a: { a: 0, k: [0, 0, 0] },
      s: { a: 0, k: [100, 100, 100] },
    },
    ao: 0,
    shapes: [
      {
        ty: "el",
        p: { a: 0, k: [0, 0] },
        s: { a: 0, k: [size, size] },
      },
      {
        ty: "st",
        c: { a: 0, k: [...color, 1] },
        o: { a: 0, k: 100 },
        w: { a: 0, k: 6 },
        lc: 2,
        lj: 2,
      },
    ],
    ip: 0,
    op: 60,
    st: 0,
  };
}

function checkLayer(color: [number, number, number]): LottieShape {
  return {
    ddd: 0,
    ind: 2,
    ty: 4,
    nm: "check",
    sr: 1,
    ks: {
      o: { a: 1, k: [{ t: 0, s: [0] }, { t: 20, s: [100] }] },
      r: { a: 0, k: 0 },
      p: { a: 0, k: [60, 60, 0] },
      a: { a: 0, k: [0, 0, 0] },
      s: { a: 1, k: [{ t: 0, s: [70, 70, 100] }, { t: 24, s: [100, 100, 100] }] },
    },
    ao: 0,
    shapes: [
      {
        ty: "sh",
        ks: {
          a: 0,
          k: {
            i: [[0, 0], [0, 0], [0, 0]],
            o: [[0, 0], [0, 0], [0, 0]],
            v: [[-16, 2], [-4, 14], [18, -12]],
            c: false,
          },
        },
      },
      {
        ty: "st",
        c: { a: 0, k: [...color, 1] },
        o: { a: 0, k: 100 },
        w: { a: 0, k: 6 },
        lc: 2,
        lj: 2,
      },
    ],
    ip: 0,
    op: 60,
    st: 0,
  };
}

const ACCENT: [number, number, number] = [0.059, 0.561, 0.408];

export const LOTTIE_SCAN = {
  v: "5.7.4",
  fr: 60,
  ip: 0,
  op: 60,
  w: 120,
  h: 120,
  nm: "scan",
  ddd: 0,
  assets: [],
  layers: [circleLayer(ACCENT, 64)],
};

export const LOTTIE_SUCCESS = {
  v: "5.7.4",
  fr: 60,
  ip: 0,
  op: 60,
  w: 120,
  h: 120,
  nm: "success",
  ddd: 0,
  assets: [],
  layers: [circleLayer(ACCENT, 72), checkLayer(ACCENT)],
};

export const LOTTIE_EMPTY = {
  v: "5.7.4",
  fr: 60,
  ip: 0,
  op: 60,
  w: 120,
  h: 120,
  nm: "empty",
  ddd: 0,
  assets: [],
  layers: [circleLayer(ACCENT, 48)],
};
