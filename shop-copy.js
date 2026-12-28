// Older snapshots also contain internal fulfillment messages. Translate them only on H5.
export function customerText(text) {
  return String(text ?? '')
    .replace(/星选(?:供应链|商城)?/g,'迈戈')
    .replace('平台自营与迈戈商品请分开结算','不同包裹请分开结算')
    .replace('迈戈规格未匹配，请核对渠道商品','商品规格已变化，请重新选择')
    .replace('平台自营仓待发货','等待发货')
    .replace('已向迈戈提交订单','订单已提交')
    .replace('渠道响应超时，正在核对原单','订单确认中，请勿重复兑换')
    .replace('查原单仍未确认，继续保留暂扣','订单仍在确认中，免疫豆暂扣中')
    .replace('迈戈确认未接单，已释放暂扣和库存占用','兑换失败，已释放暂扣的免疫豆')
    .replace('迈戈物流 · ','')
    .replace('迈戈仓库','仓库')
    .replace(/(?:迈戈|平台)演示退货仓/g,'演示退货仓')
    .replace(/平台已(?:登记)?发货/,'商品已发货')
    .replace('迈戈审核已通过','售后审核已通过')
    .replace('迈戈已驳回申请','售后申请已驳回')
    .replace('迈戈已接单','订单已确认')
    .replace('由渠道核实后处理','核实后处理')
    .replace(/（模拟(?:回传)?）/g,'')
    .replace(/(?:迈戈|平台)已/g,'已')
    .replace(/平台自营|专家说自营|迈戈|自营|第三方(?:选品)?|渠道/g,'商城');
}
