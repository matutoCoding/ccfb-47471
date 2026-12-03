// ============================================================
// 本文件由 scripts/verify.ts 自动生成，请勿手工编辑。
// 生成时间：2026-12-03T19:48:45.150Z
// 内容：标定系数、24 点航次网位仪记录与仿真轨迹、比对统计、
//       三网具同工况稳态缓存、性能/规模门禁结果。
// ============================================================
export const SEED_BUNDLE = {
  "version": 1,
  "generatedAt": "2026-12-03T19:48:45.150Z",
  "tuning": {
    "dragScale": 1,
    "floatScale": 0.22,
    "ballastScale": 0.45,
    "boardLiftScale": 1,
    "boardDragScale": 1,
    "mouthGeomScale": 1
  },
  "protocol": {
    "rounds": 240,
    "averageLast": 40,
    "iterations": 6,
    "maxMove": 0.05
  },
  "benchmark": {
    "roundMsK5": 19.09,
    "nodeCount": 62235,
    "netNodeCount": 62230,
    "edgeCount": 124466
  },
  "gears": {
    "gear-yt520": {
      "netNodeCount": 62230,
      "nodeCount": 62235,
      "edgeCount": 124466
    },
    "gear-dw380": {
      "netNodeCount": 66555,
      "nodeCount": 66560,
      "edgeCount": 133116
    },
    "gear-xy260": {
      "netNodeCount": 55020,
      "nodeCount": 55025,
      "edgeCount": 110046
    }
  },
  "voyage": {
    "meta": {
      "id": "voyage-demo-20261118",
      "name": "浙远渔889 · 2026-11-18 北太平洋拖网航次",
      "vessel": "浙远渔 889",
      "date": "2026-11-18",
      "gearId": "gear-yt520",
      "boardId": "board-v65",
      "note": "24 个网位仪采样点（15min/点），含变速、变深、海流转向过程；记录为内置合成实测数据。"
    },
    "samples": [
      {
        "tMin": 0,
        "speedKn": 3.4,
        "warpM": 1250,
        "depthM": 210,
        "currentMs": 0.3,
        "currentDirDeg": 20,
        "mouthHeightM": 16.04,
        "mouthWidthM": 50.74,
        "netDepthM": 116.5,
        "source": "网位仪（合成测试航次，MK-3 模拟记录）"
      },
      {
        "tMin": 15,
        "speedKn": 3.5,
        "warpM": 1280,
        "depthM": 215,
        "currentMs": 0.32,
        "currentDirDeg": 18,
        "mouthHeightM": 16,
        "mouthWidthM": 49.97,
        "netDepthM": 116,
        "source": "网位仪（合成测试航次，MK-3 模拟记录）"
      },
      {
        "tMin": 30,
        "speedKn": 3.6,
        "warpM": 1300,
        "depthM": 220,
        "currentMs": 0.35,
        "currentDirDeg": 15,
        "mouthHeightM": 15.95,
        "mouthWidthM": 50.12,
        "netDepthM": 121.3,
        "source": "网位仪（合成测试航次，MK-3 模拟记录）"
      },
      {
        "tMin": 45,
        "speedKn": 3.7,
        "warpM": 1320,
        "depthM": 225,
        "currentMs": 0.38,
        "currentDirDeg": 12,
        "mouthHeightM": 16.03,
        "mouthWidthM": 49.87,
        "netDepthM": 123.6,
        "source": "网位仪（合成测试航次，MK-3 模拟记录）"
      },
      {
        "tMin": 60,
        "speedKn": 3.8,
        "warpM": 1340,
        "depthM": 230,
        "currentMs": 0.4,
        "currentDirDeg": 10,
        "mouthHeightM": 15.7,
        "mouthWidthM": 50.12,
        "netDepthM": 126.2,
        "source": "网位仪（合成测试航次，MK-3 模拟记录）"
      },
      {
        "tMin": 75,
        "speedKn": 3.9,
        "warpM": 1360,
        "depthM": 235,
        "currentMs": 0.42,
        "currentDirDeg": 8,
        "mouthHeightM": 15.77,
        "mouthWidthM": 49.89,
        "netDepthM": 128.7,
        "source": "网位仪（合成测试航次，MK-3 模拟记录）"
      },
      {
        "tMin": 90,
        "speedKn": 4,
        "warpM": 1380,
        "depthM": 240,
        "currentMs": 0.45,
        "currentDirDeg": 5,
        "mouthHeightM": 15.53,
        "mouthWidthM": 50.23,
        "netDepthM": 132.1,
        "source": "网位仪（合成测试航次，MK-3 模拟记录）"
      },
      {
        "tMin": 105,
        "speedKn": 4.2,
        "warpM": 1320,
        "depthM": 235,
        "currentMs": 0.4,
        "currentDirDeg": 0,
        "mouthHeightM": 15.6,
        "mouthWidthM": 50.7,
        "netDepthM": 128.5,
        "source": "网位仪（合成测试航次，MK-3 模拟记录）"
      },
      {
        "tMin": 120,
        "speedKn": 4.4,
        "warpM": 1200,
        "depthM": 220,
        "currentMs": 0.3,
        "currentDirDeg": -10,
        "mouthHeightM": 16.19,
        "mouthWidthM": 50.18,
        "netDepthM": 123.7,
        "source": "网位仪（合成测试航次，MK-3 模拟记录）"
      },
      {
        "tMin": 135,
        "speedKn": 4.5,
        "warpM": 1150,
        "depthM": 210,
        "currentMs": 0.25,
        "currentDirDeg": -20,
        "mouthHeightM": 15.88,
        "mouthWidthM": 50.72,
        "netDepthM": 113,
        "source": "网位仪（合成测试航次，MK-3 模拟记录）"
      },
      {
        "tMin": 150,
        "speedKn": 4.3,
        "warpM": 1180,
        "depthM": 205,
        "currentMs": 0.22,
        "currentDirDeg": -30,
        "mouthHeightM": 16.04,
        "mouthWidthM": 50.86,
        "netDepthM": 114.7,
        "source": "网位仪（合成测试航次，MK-3 模拟记录）"
      },
      {
        "tMin": 165,
        "speedKn": 4,
        "warpM": 1250,
        "depthM": 200,
        "currentMs": 0.25,
        "currentDirDeg": -45,
        "mouthHeightM": 16.29,
        "mouthWidthM": 50.27,
        "netDepthM": 111.9,
        "source": "网位仪（合成测试航次，MK-3 模拟记录）"
      },
      {
        "tMin": 180,
        "speedKn": 3.8,
        "warpM": 1350,
        "depthM": 210,
        "currentMs": 0.35,
        "currentDirDeg": -60,
        "mouthHeightM": 15.92,
        "mouthWidthM": 50.37,
        "netDepthM": 118.3,
        "source": "网位仪（合成测试航次，MK-3 模拟记录）"
      },
      {
        "tMin": 195,
        "speedKn": 3.6,
        "warpM": 1450,
        "depthM": 225,
        "currentMs": 0.5,
        "currentDirDeg": -80,
        "mouthHeightM": 15.88,
        "mouthWidthM": 50.16,
        "netDepthM": 125.3,
        "source": "网位仪（合成测试航次，MK-3 模拟记录）"
      },
      {
        "tMin": 210,
        "speedKn": 3.4,
        "warpM": 1550,
        "depthM": 245,
        "currentMs": 0.62,
        "currentDirDeg": -95,
        "mouthHeightM": 15.85,
        "mouthWidthM": 50.38,
        "netDepthM": 136.5,
        "source": "网位仪（合成测试航次，MK-3 模拟记录）"
      },
      {
        "tMin": 225,
        "speedKn": 3.3,
        "warpM": 1650,
        "depthM": 260,
        "currentMs": 0.7,
        "currentDirDeg": -110,
        "mouthHeightM": 15.27,
        "mouthWidthM": 50.63,
        "netDepthM": 143.1,
        "source": "网位仪（合成测试航次，MK-3 模拟记录）"
      },
      {
        "tMin": 240,
        "speedKn": 3.2,
        "warpM": 1700,
        "depthM": 270,
        "currentMs": 0.72,
        "currentDirDeg": -130,
        "mouthHeightM": 15.73,
        "mouthWidthM": 50.11,
        "netDepthM": 146.7,
        "source": "网位仪（合成测试航次，MK-3 模拟记录）"
      },
      {
        "tMin": 255,
        "speedKn": 3.2,
        "warpM": 1720,
        "depthM": 275,
        "currentMs": 0.68,
        "currentDirDeg": -150,
        "mouthHeightM": 15.65,
        "mouthWidthM": 50.4,
        "netDepthM": 151.4,
        "source": "网位仪（合成测试航次，MK-3 模拟记录）"
      },
      {
        "tMin": 270,
        "speedKn": 3.3,
        "warpM": 1680,
        "depthM": 270,
        "currentMs": 0.6,
        "currentDirDeg": 165,
        "mouthHeightM": 16.04,
        "mouthWidthM": 50.64,
        "netDepthM": 148.3,
        "source": "网位仪（合成测试航次，MK-3 模拟记录）"
      },
      {
        "tMin": 285,
        "speedKn": 3.5,
        "warpM": 1600,
        "depthM": 260,
        "currentMs": 0.52,
        "currentDirDeg": 175,
        "mouthHeightM": 16.23,
        "mouthWidthM": 49.96,
        "netDepthM": 142.5,
        "source": "网位仪（合成测试航次，MK-3 模拟记录）"
      },
      {
        "tMin": 300,
        "speedKn": 3.7,
        "warpM": 1500,
        "depthM": 250,
        "currentMs": 0.45,
        "currentDirDeg": 160,
        "mouthHeightM": 16.09,
        "mouthWidthM": 50.17,
        "netDepthM": 137.3,
        "source": "网位仪（合成测试航次，MK-3 模拟记录）"
      },
      {
        "tMin": 315,
        "speedKn": 3.8,
        "warpM": 1450,
        "depthM": 240,
        "currentMs": 0.4,
        "currentDirDeg": 140,
        "mouthHeightM": 16.13,
        "mouthWidthM": 49.77,
        "netDepthM": 133.5,
        "source": "网位仪（合成测试航次，MK-3 模拟记录）"
      },
      {
        "tMin": 330,
        "speedKn": 3.6,
        "warpM": 1400,
        "depthM": 230,
        "currentMs": 0.36,
        "currentDirDeg": 120,
        "mouthHeightM": 16,
        "mouthWidthM": 50.46,
        "netDepthM": 126.8,
        "source": "网位仪（合成测试航次，MK-3 模拟记录）"
      },
      {
        "tMin": 345,
        "speedKn": 3.5,
        "warpM": 1350,
        "depthM": 225,
        "currentMs": 0.34,
        "currentDirDeg": 100,
        "mouthHeightM": 15.8,
        "mouthWidthM": 50.06,
        "netDepthM": 121.7,
        "source": "网位仪（合成测试航次，MK-3 模拟记录）"
      }
    ],
    "trace": [
      {
        "tMin": 0,
        "h": 15.92,
        "w": 50.43,
        "sweep": 68,
        "resistanceKn": 249.16,
        "maxTensionN": 449,
        "meanTensionN": 2.9
      },
      {
        "tMin": 15,
        "h": 15.92,
        "w": 50.44,
        "sweep": 68,
        "resistanceKn": 271.44,
        "maxTensionN": 468,
        "meanTensionN": 3
      },
      {
        "tMin": 30,
        "h": 15.92,
        "w": 50.45,
        "sweep": 68,
        "resistanceKn": 296.55,
        "maxTensionN": 491,
        "meanTensionN": 3.2
      },
      {
        "tMin": 45,
        "h": 15.92,
        "w": 50.46,
        "sweep": 68.66,
        "resistanceKn": 322.93,
        "maxTensionN": 515,
        "meanTensionN": 3.4
      },
      {
        "tMin": 60,
        "h": 15.92,
        "w": 50.47,
        "sweep": 69.75,
        "resistanceKn": 347.32,
        "maxTensionN": 537,
        "meanTensionN": 3.5
      },
      {
        "tMin": 75,
        "h": 15.92,
        "w": 50.48,
        "sweep": 70.87,
        "resistanceKn": 372.73,
        "maxTensionN": 560,
        "meanTensionN": 3.7
      },
      {
        "tMin": 90,
        "h": 15.92,
        "w": 50.5,
        "sweep": 72.19,
        "resistanceKn": 402.54,
        "maxTensionN": 587,
        "meanTensionN": 3.8
      },
      {
        "tMin": 105,
        "h": 15.92,
        "w": 50.51,
        "sweep": 73.07,
        "resistanceKn": 408.65,
        "maxTensionN": 603,
        "meanTensionN": 4
      },
      {
        "tMin": 120,
        "h": 15.92,
        "w": 50.51,
        "sweep": 73.06,
        "resistanceKn": 385.21,
        "maxTensionN": 601,
        "meanTensionN": 4
      },
      {
        "tMin": 135,
        "h": 15.92,
        "w": 50.51,
        "sweep": 72.92,
        "resistanceKn": 373.18,
        "maxTensionN": 596,
        "meanTensionN": 4
      },
      {
        "tMin": 150,
        "h": 15.92,
        "w": 50.48,
        "sweep": 70.59,
        "resistanceKn": 336.67,
        "maxTensionN": 550,
        "meanTensionN": 3.6
      },
      {
        "tMin": 165,
        "h": 15.92,
        "w": 50.46,
        "sweep": 68.15,
        "resistanceKn": 302.55,
        "maxTensionN": 504,
        "meanTensionN": 3.3
      },
      {
        "tMin": 180,
        "h": 15.92,
        "w": 50.45,
        "sweep": 68,
        "resistanceKn": 291.71,
        "maxTensionN": 481,
        "meanTensionN": 3.1
      },
      {
        "tMin": 195,
        "h": 15.92,
        "w": 50.43,
        "sweep": 68,
        "resistanceKn": 262.48,
        "maxTensionN": 443,
        "meanTensionN": 2.8
      },
      {
        "tMin": 210,
        "h": 15.93,
        "w": 50.4,
        "sweep": 68,
        "resistanceKn": 221.36,
        "maxTensionN": 397,
        "meanTensionN": 2.4
      },
      {
        "tMin": 225,
        "h": 15.93,
        "w": 50.39,
        "sweep": 68,
        "resistanceKn": 180.3,
        "maxTensionN": 356,
        "meanTensionN": 2.1
      },
      {
        "tMin": 240,
        "h": 15.93,
        "w": 50.36,
        "sweep": 68,
        "resistanceKn": 122.44,
        "maxTensionN": 309,
        "meanTensionN": 1.8
      },
      {
        "tMin": 255,
        "h": 15.93,
        "w": 50.35,
        "sweep": 68,
        "resistanceKn": 90.31,
        "maxTensionN": 296,
        "meanTensionN": 1.6
      },
      {
        "tMin": 270,
        "h": 15.93,
        "w": 50.36,
        "sweep": 68,
        "resistanceKn": 92.65,
        "maxTensionN": 295,
        "meanTensionN": 1.7
      },
      {
        "tMin": 285,
        "h": 15.93,
        "w": 50.37,
        "sweep": 68,
        "resistanceKn": 116.14,
        "maxTensionN": 307,
        "meanTensionN": 1.8
      },
      {
        "tMin": 300,
        "h": 15.93,
        "w": 50.38,
        "sweep": 68,
        "resistanceKn": 149.58,
        "maxTensionN": 337,
        "meanTensionN": 2.1
      },
      {
        "tMin": 315,
        "h": 15.93,
        "w": 50.4,
        "sweep": 68,
        "resistanceKn": 183.51,
        "maxTensionN": 370,
        "meanTensionN": 2.3
      },
      {
        "tMin": 330,
        "h": 15.93,
        "w": 50.4,
        "sweep": 68,
        "resistanceKn": 186.21,
        "maxTensionN": 376,
        "meanTensionN": 2.3
      },
      {
        "tMin": 345,
        "h": 15.93,
        "w": 50.41,
        "sweep": 68,
        "resistanceKn": 197.78,
        "maxTensionN": 391,
        "meanTensionN": 2.5
      }
    ],
    "stats": {
      "n": 24,
      "meanErrPct": 1.17,
      "maxErrPct": 4.29,
      "rmseM": 0.24,
      "within10": true,
      "perPoint": [
        {
          "tMin": 0,
          "measured": 16.04,
          "simulated": 15.92,
          "errPct": 0.7
        },
        {
          "tMin": 15,
          "measured": 16,
          "simulated": 15.92,
          "errPct": 0.51
        },
        {
          "tMin": 30,
          "measured": 15.95,
          "simulated": 15.92,
          "errPct": 0.15
        },
        {
          "tMin": 45,
          "measured": 16.03,
          "simulated": 15.92,
          "errPct": 0.7
        },
        {
          "tMin": 60,
          "measured": 15.7,
          "simulated": 15.92,
          "errPct": 1.38
        },
        {
          "tMin": 75,
          "measured": 15.77,
          "simulated": 15.92,
          "errPct": 0.95
        },
        {
          "tMin": 90,
          "measured": 15.53,
          "simulated": 15.92,
          "errPct": 2.47
        },
        {
          "tMin": 105,
          "measured": 15.6,
          "simulated": 15.92,
          "errPct": 2.03
        },
        {
          "tMin": 120,
          "measured": 16.19,
          "simulated": 15.92,
          "errPct": 1.72
        },
        {
          "tMin": 135,
          "measured": 15.88,
          "simulated": 15.92,
          "errPct": 0.2
        },
        {
          "tMin": 150,
          "measured": 16.04,
          "simulated": 15.92,
          "errPct": 0.73
        },
        {
          "tMin": 165,
          "measured": 16.29,
          "simulated": 15.92,
          "errPct": 2.27
        },
        {
          "tMin": 180,
          "measured": 15.92,
          "simulated": 15.92,
          "errPct": 0.02
        },
        {
          "tMin": 195,
          "measured": 15.88,
          "simulated": 15.92,
          "errPct": 0.31
        },
        {
          "tMin": 210,
          "measured": 15.85,
          "simulated": 15.93,
          "errPct": 0.5
        },
        {
          "tMin": 225,
          "measured": 15.27,
          "simulated": 15.93,
          "errPct": 4.29
        },
        {
          "tMin": 240,
          "measured": 15.73,
          "simulated": 15.93,
          "errPct": 1.27
        },
        {
          "tMin": 255,
          "measured": 15.65,
          "simulated": 15.93,
          "errPct": 1.81
        },
        {
          "tMin": 270,
          "measured": 16.04,
          "simulated": 15.93,
          "errPct": 0.66
        },
        {
          "tMin": 285,
          "measured": 16.23,
          "simulated": 15.93,
          "errPct": 1.86
        },
        {
          "tMin": 300,
          "measured": 16.09,
          "simulated": 15.93,
          "errPct": 1.02
        },
        {
          "tMin": 315,
          "measured": 16.13,
          "simulated": 15.93,
          "errPct": 1.25
        },
        {
          "tMin": 330,
          "measured": 16,
          "simulated": 15.93,
          "errPct": 0.42
        },
        {
          "tMin": 345,
          "measured": 15.8,
          "simulated": 15.93,
          "errPct": 0.81
        }
      ]
    }
  },
  "gearSteady": {
    "gear-yt520": {
      "boardId": "board-v65",
      "h": 15.52,
      "w": 50.66,
      "wingspan": 48.54,
      "sweep": 68,
      "area": 617.7,
      "resistanceKn": 296.55,
      "maxTensionN": 427,
      "netNodeCount": 62230,
      "edgeCount": 124466,
      "elapsedMs": 4026
    },
    "gear-dw380": {
      "boardId": "board-r42",
      "h": 10.45,
      "w": 39.1,
      "wingspan": 37.22,
      "sweep": 56,
      "area": 320.8,
      "resistanceKn": 286.9,
      "maxTensionN": 398,
      "netNodeCount": 66555,
      "edgeCount": 133116,
      "elapsedMs": 4738
    },
    "gear-xy260": {
      "boardId": "board-e50",
      "h": 8.96,
      "w": 25.13,
      "wingspan": 24.19,
      "sweep": 42,
      "area": 176.9,
      "resistanceKn": 289.41,
      "maxTensionN": 424,
      "netNodeCount": 55020,
      "edgeCount": 110046,
      "elapsedMs": 3471
    }
  },
  "gates": {
    "minNetNodes": 55020,
    "nodeGate": true,
    "maxErrPct": 4.29,
    "errGate": true,
    "meanErrPct": 1.17,
    "meanGate": true,
    "roundMsK5": 19.09,
    "perfGate": true,
    "pass": true
  }
};
