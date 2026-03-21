/**
 * eye-motions.ts - 眼睛运动参数
 * 
 * 定义眼睛扫视（saccade）的时间间隔分布
 * 模拟自然的眼球运动模式
 */

// 眼睛扫视间隔步长（毫秒）
const EYE_SACCADE_INT_STEP = 400

// 累积概率分布表
// [累积概率, 时间间隔（毫秒）]
const EYE_SACCADE_INT_P = [
  [0.075, 800],   // 7.5% 概率：800ms
  [0.110, 0],     // 11.0% 概率：0ms
  [0.125, 0],     // 12.5% 概率：0ms
  [0.140, 0],     // 14.0% 概率：0ms
  [0.125, 0],     // 12.5% 概率：0ms
  [0.050, 0],     // 5.0% 概率：0ms
  [0.040, 0],     // 4.0% 概率：0ms
  [0.030, 0],     // 3.0% 概率：0ms
  [0.020, 0],     // 2.0% 概率：0ms
  [1.000, 0],     // 100% 概率：0ms
]

// 预处理累积概率分布
for (let i = 1; i < EYE_SACCADE_INT_P.length; i++) {
  EYE_SACCADE_INT_P[i][0] += EYE_SACCADE_INT_P[i - 1][0]
  EYE_SACCADE_INT_P[i][1] = EYE_SACCADE_INT_P[i - 1][1] + EYE_SACCADE_INT_STEP
}

/**
 * 生成随机眼睛扫视间隔
 * @returns 间隔时间（毫秒）
 */
export function randomSaccadeInterval(): number {
  const r = Math.random()
  for (let i = 0; i < EYE_SACCADE_INT_P.length; i++) {
    if (r <= EYE_SACCADE_INT_P[i][0]) {
      return EYE_SACCADE_INT_P[i][1] + Math.random() * EYE_SACCADE_INT_STEP
    }
  }
  return EYE_SACCADE_INT_P[EYE_SACCADE_INT_P.length - 1][1] + Math.random() * EYE_SACCADE_INT_STEP
}
