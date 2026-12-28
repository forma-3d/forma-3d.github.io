// Готовые примеры в том же формате, в котором отвечает ИИ.
const J = s => s.trim().split('\n').map(l => JSON.parse(l));
export const DEMOS = {
  'Кресло': J(`
{"op":"object","name":"Кресло"}
{"op":"part","name":"Рама сиденья","shape":"box","round":0.3,"size":[1.5,0.12,1.36],"pos":[0,0.5,0],"color":"#6b452e","finish":"matte"}
{"op":"part","name":"Подушка сиденья","shape":"box","round":0.75,"size":[1.36,0.34,1.3],"pos":[0,0.72,0.04],"color":"#4a6b63","finish":"matte"}
{"op":"part","name":"Спинка","shape":"box","round":0.7,"size":[1.36,1.2,0.3],"pos":[0,1.34,-0.62],"rot":[-13,0,0],"color":"#4a6b63","finish":"matte"}
{"op":"part","name":"Рама спинки","shape":"box","round":0.4,"size":[1.44,1.12,0.09],"pos":[0,1.28,-0.79],"rot":[-13,0,0],"color":"#6b452e","finish":"matte"}
{"op":"part","name":"Поясничная подушка","shape":"box","round":0.95,"size":[0.86,0.46,0.24],"pos":[0,1.1,-0.3],"rot":[-16,0,0],"color":"#d9b27c","finish":"matte"}
{"op":"part","name":"Передняя ножка","shape":"cylinder","top":1.5,"from":[0.72,0,0.72],"to":[0.66,1.02,0.56],"size":[0.07,1,0.07],"color":"#6b452e","finish":"matte","mirror":true}
{"op":"part","name":"Задняя ножка","shape":"cylinder","top":1.5,"from":[0.72,0,-0.86],"to":[0.66,1.06,-0.62],"size":[0.07,1,0.07],"color":"#6b452e","finish":"matte","mirror":true}
{"op":"part","name":"Подлокотник","shape":"box","round":0.8,"from":[0.69,1.08,-0.72],"to":[0.69,1.04,0.68],"size":[0.17,1,0.07],"color":"#7d5236","finish":"matte","mirror":true}
{"op":"part","name":"Поперечина","shape":"cylinder","from":[-0.68,0.34,0.66],"to":[0.68,0.34,0.66],"size":[0.05,1,0.05],"color":"#6b452e","finish":"matte"}
{"op":"say","text":"Кресло с деревянной рамой. Двойной щелчок по детали выбирает её отдельно."}`),
  'Настольная лампа': J(`
{"op":"object","name":"Настольная лампа"}
{"op":"part","name":"Основание","shape":"cylinder","size":[0.98,0.09,0.98],"pos":[0,0.045,0],"color":"#2f6655"}
{"op":"part","name":"Втулка","shape":"cylinder","size":[0.2,0.12,0.2],"pos":[0,0.14,0],"color":"#c9a35c","finish":"metal"}
{"op":"part","name":"Нижнее плечо","shape":"capsule","from":[0,0.16,0.045],"to":[-0.5,1.12,0.045],"size":[0.045,1,0.045],"color":"#c9a35c","finish":"metal"}
{"op":"part","name":"Нижнее плечо, пара","shape":"capsule","from":[0,0.16,-0.045],"to":[-0.5,1.12,-0.045],"size":[0.045,1,0.045],"color":"#c9a35c","finish":"metal"}
{"op":"part","name":"Шарнир","shape":"cylinder","size":[0.17,0.2,0.17],"pos":[-0.5,1.12,0],"rot":[90,0,0],"color":"#2b2e33"}
{"op":"part","name":"Верхнее плечо","shape":"capsule","from":[-0.5,1.12,0],"to":[0.42,1.86,0],"size":[0.06,1,0.06],"color":"#c9a35c","finish":"metal"}
{"op":"part","name":"Поворотный узел","shape":"sphere","size":[0.15,0.15,0.15],"pos":[0.42,1.86,0],"color":"#2b2e33"}
{"op":"part","name":"Абажур","shape":"lathe","points":[[0,0.2],[0.12,0.2],[0.17,0.14],[0.22,0.02],[0.46,-0.3],[0.44,-0.3],[0.2,0],[0,0.1]],"pos":[0.52,1.68,0],"rot":[0,0,24],"color":"#2f6655"}
{"op":"part","name":"Лампочка","shape":"sphere","size":[0.26,0.26,0.26],"pos":[0.59,1.5,0],"color":"#ffdf9e","finish":"glow"}
{"op":"part","name":"Выключатель","shape":"cylinder","size":[0.1,0.05,0.1],"pos":[0.2,0.1,0.26],"color":"#c9a35c","finish":"metal"}
{"op":"part","name":"Провод","shape":"tube","points":[[0,0.05,-0.46],[0.1,0.02,-0.7],[0.5,0.02,-0.86],[1.0,0.02,-0.7],[1.4,0.02,-0.9]],"radius":0.02,"color":"#2b2e33","finish":"matte"}
{"op":"say","text":"Лампа с латунными плечами и тёмным абажуром."}`),
  'Современный дом': J(`
{"op":"object","name":"Современный дом"}
{"op":"part","name":"Участок","shape":"box","round":0.2,"size":[6,0.16,4.6],"pos":[0,0.08,0],"color":"#7f9465","finish":"matte"}
{"op":"part","name":"Терраса","shape":"box","round":0.05,"size":[4.2,0.1,1.5],"pos":[0.5,0.2,1.2],"color":"#a9764c","finish":"matte"}
{"op":"part","name":"Шов настила","shape":"box","round":0,"size":[4.2,0.01,0.02],"pos":[0.5,0.252,0.6],"color":"#6f4a2d","finish":"matte","repeat":{"count":7,"step":[0,0,0.2]}}
{"op":"part","name":"Первый этаж","shape":"box","round":0.01,"size":[3.4,1.1,1.9],"pos":[0.1,0.71,-0.5],"color":"#e9e6e0","finish":"matte"}
{"op":"part","name":"Второй этаж","shape":"box","round":0.01,"size":[2.6,1.05,2.3],"pos":[-0.7,1.87,-0.35],"color":"#3c4046","finish":"matte"}
{"op":"part","name":"Плита первого этажа","shape":"box","round":0.02,"size":[4.4,0.12,2.7],"pos":[0.4,1.32,-0.25],"color":"#f4f2ee","finish":"matte"}
{"op":"part","name":"Крыша","shape":"box","round":0.02,"size":[2.9,0.12,2.7],"pos":[-0.7,2.45,-0.3],"color":"#f4f2ee","finish":"matte"}
{"op":"part","name":"Витраж","shape":"box","round":0,"size":[2.1,0.92,0.05],"pos":[0.6,0.72,0.46],"color":"#ffd58a","finish":"glow"}
{"op":"part","name":"Рама витража","shape":"box","round":0,"size":[0.05,0.96,0.08],"pos":[-0.45,0.72,0.47],"color":"#26292d","repeat":{"count":5,"step":[0.525,0,0]}}
{"op":"part","name":"Дверь","shape":"box","round":0.05,"size":[0.52,0.94,0.07],"pos":[-1.05,0.72,0.46],"color":"#a9764c","finish":"matte"}
{"op":"part","name":"Ручка двери","shape":"cylinder","size":[0.03,0.34,0.03],"pos":[-0.87,0.72,0.52],"color":"#d8dade","finish":"metal"}
{"op":"part","name":"Панорамное окно","shape":"box","round":0,"size":[1.8,0.72,0.05],"pos":[-0.75,1.88,0.8],"color":"#ffd58a","finish":"glow"}
{"op":"part","name":"Рама окна","shape":"box","round":0,"size":[0.05,0.76,0.08],"pos":[-1.65,1.88,0.81],"color":"#1e2023","repeat":{"count":4,"step":[0.6,0,0]}}
{"op":"part","name":"Опора навеса","shape":"cylinder","size":[0.08,1.02,0.08],"pos":[2.42,0.76,0.92],"color":"#26292d"}
{"op":"part","name":"Опора сзади","shape":"cylinder","size":[0.08,1.02,0.08],"pos":[2.42,0.76,-1.4],"color":"#26292d"}
{"op":"part","name":"Борт балкона","shape":"box","round":0,"size":[1.95,0.34,0.03],"pos":[1.6,1.56,1.02],"color":"#9fd0dc","finish":"glass"}
{"op":"part","name":"Борт балкона сбоку","shape":"box","round":0,"size":[0.03,0.34,2.4],"pos":[2.55,1.56,-0.18],"color":"#9fd0dc","finish":"glass"}
{"op":"part","name":"Бассейн, бортик","shape":"box","round":0.1,"size":[2.1,0.08,0.86],"pos":[0.9,0.27,1.5],"color":"#dcdad4","finish":"matte"}
{"op":"part","name":"Вода","shape":"box","round":0.05,"size":[1.9,0.05,0.66],"pos":[0.9,0.295,1.5],"color":"#3aa7c4"}
{"op":"part","name":"Плитка дорожки","shape":"box","round":0.05,"size":[0.6,0.04,0.3],"pos":[-1.85,0.17,0.75],"color":"#cfccc4","finish":"matte","repeat":{"count":4,"step":[0,0,0.42]}}
{"op":"part","name":"Ствол","shape":"cylinder","top":0.6,"size":[0.13,1.1,0.13],"pos":[-2.5,0.7,-0.4],"color":"#6b4a35","finish":"matte"}
{"op":"part","name":"Крона","shape":"sphere","size":[0.95,1.5,0.95],"pos":[-2.5,1.75,-0.4],"color":"#5d7d4a","finish":"matte"}
{"op":"part","name":"Куст","shape":"sphere","size":[0.46,0.4,0.46],"pos":[2.7,0.3,0.3],"color":"#5d7d4a","finish":"matte","repeat":{"count":3,"step":[0,0,-0.55]}}
{"op":"say","text":"Двухэтажный дом с террасой и бассейном."}`),
};
