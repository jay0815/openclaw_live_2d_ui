/**
 * animation.ts - 闲暇眼动动画
 * 
 * 模拟自然的眼球扫视和头部运动
 * 当鼠标静止时自动触发随机眼动
 */
import type { InternalModel } from 'pixi-live2d-display/cubism4'

import { randomSaccadeInterval } from './eye-motions'

/**
 * 创建闲暇眼动动画控制器
 * 
 * 使用方法：
 * 1. 调用 update() 更新动画状态
 * 2. 在动画循环中定期调用
 */
export function useLive2DIdleEyeFocus() {
  // ========== 状态变量 ==========
  let nextSaccadeTime = -1          // 下次扫视时间
  let focusTarget: [number, number] | undefined  // 当前焦点目标
  let lastUpdateTime = -1           // 上次更新时间

  /**
   * 生成随机浮点数
   * @param min 最小值
   * @param max 最大值
   */
  function randFloat(min: number, max: number): number {
    return min + Math.random() * (max - min)
  }

  /**
   * 线性插值
   * @param a 起始值
   * @param b 结束值
   * @param t 插值因子（0-1）
   */
  function lerp(a: number, b: number, t: number): number {
    return a + (b - a) * t
  }

  /**
   * 更新闲暇眼动动画
   * 
   * @param model Live2D 内部模型
   * @param now 当前时间（秒）
   */
  function update(model: InternalModel, now: number) {
    // 检查是否需要触发新的扫视
    if (now >= nextSaccadeTime || now < lastUpdateTime) {
      // 生成随机焦点目标
      focusTarget = [randFloat(-1, 1), randFloat(-1, 0.7)]
      lastUpdateTime = now
      nextSaccadeTime = now + (randomSaccadeInterval() / 1000)
      
      // 设置焦点（头部跟随）
      model.focusController.focus(focusTarget[0] * 0.5, focusTarget[1] * 0.5, false)
    }

    // 更新焦点控制器
    model.focusController.update(now - lastUpdateTime)
    
    // 直接设置眼球参数（平滑过渡）
    const coreModel = model.coreModel as any
    const currentX = coreModel.getParameterValueById('ParamEyeBallX')
    const currentY = coreModel.getParameterValueById('ParamEyeBallY')
    
    coreModel.setParameterValueById('ParamEyeBallX', lerp(currentX, focusTarget![0], 0.3))
    coreModel.setParameterValueById('ParamEyeBallY', lerp(currentY, focusTarget![1], 0.3))
  }

  return { update }
}
