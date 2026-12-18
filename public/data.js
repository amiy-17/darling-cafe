export const categories = ['Coffee','Tea','Breakfast','Mains','Bites'];
const lines = [
 ['espresso','Espresso','Coffee',80,'Rich and intense, a classic shot of coffee.','espresso-coffee',true,false],
 ['latte','Café Latte','Coffee',100,'Silky steamed milk over a rich espresso shot.','latte-coffee',true,true],
 ['cappuccino','Cappuccino','Coffee',90,'Espresso, velvety milk and a cloud of foam.','cappuccino-coffee',true,false],
 ['cold-brew','Cold Brew','Coffee',105,'Slow-steeped coffee served refreshingly over ice.','cold-brew-coffee',true,true],
 ['frappe','Coffee Frappé','Coffee',125,'A creamy, ice-blended coffee treat.','frappe-coffee',true,false],
 ['black-tea','Black Tea','Tea',50,'A bold and full-bodied classic infusion.','black-tea',true,false],
 ['green-tea','Green Tea','Tea',50,'Light, fresh and delicately fragrant.','green-tea',true,false],
 ['white-tea','White Tea','Tea',40,'A delicate cup with a naturally gentle flavour.','white-tea',true,false],
 ['herbal-tea','Herbal Tea','Tea',60,'A soothing blend of fragrant herbs.','herbal-tea',true,false],
 ['rooibos','Rooibos Tea','Tea',65,'Naturally sweet red bush tea.','rooibos-tea',true,false],
 ['oolong','Oolong Tea','Tea',45,'A balanced, aromatic semi-oxidised tea.','oolong-tea',true,false],
 ['oats-idli','Oats Idli','Breakfast',150,'Soft steamed oat cakes with chutney.','oats-idli',true,false],
 ['sali-par-eedu','Sali Par Eedu','Breakfast',200,'Parsi-style eggs with crisp potato straws.','sali-par-eedu',false,false],
 ['pancakes','Berry Pancakes','Breakfast',120,'Fluffy stacked pancakes with berries.','pancake',true,true],
 ['omelet','Spanish Omelet','Breakfast',100,'A golden, savoury egg and potato omelet.','spanish-omelet',false,false],
 ['rogan-josh','Rogan Josh','Mains',285,'Slow-cooked Kashmiri lamb curry with aromatic spices.','popular-1',false,true],
 ['korma','Korma','Mains',250,'A creamy, gently spiced yoghurt-based curry.','popular-2',false,false],
 ['vindaloo','Vindaloo','Mains',270,'A fiery Goan classic with tangy, warming spices.','popular-3',false,false],
 ['thali','Darling’s Thali','Mains',290,'A generous tasting plate of comforting Indian favourites.','popular-5',false,false],
 ['fish-curry','Fish Curry','Mains',280,'Tender fish in a fragrant coastal-style curry.','popular-4',false,false],
 ['tandoor','Tandoor Chicken','Mains',300,'Charred spice-marinated chicken, served hot.','popular-6',false,false],
 ['croque','Croque Monsieur','Bites',120,'A toasted French-style sandwich with melted cheese.','croque-monsieur',false,false],
 ['empanadas','Empanadas','Bites',120,'Golden savoury pastries with a delicious filling.','empanadas',false,true],
 ['bacon-sandwich','Bacon Sandwich','Bites',180,'Crisp bacon on toasted bread.','bacon-sandwich',false,false],
];
export const menu = lines.map(([id,name,category,price,description,image,plant,featured])=>({id,name,category,price,description,image,plant,featured,available:true}));
export const times = Array.from({length:25},(_,i)=>{const n=600+i*30;return String(Math.floor(n/60)).padStart(2,'0')+':'+String(n%60).padStart(2,'0')});
export const purposes=['Casual visit','Get-together','Office meeting','Birthday','Other'];
export const orderStatuses=['Pending','Accepted','Preparing','Ready','Completed','Cancelled'];
export const reservationStatuses=['Pending','Confirmed','Seated','Completed','Cancelled'];
