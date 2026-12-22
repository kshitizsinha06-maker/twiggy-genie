import type {Profile,Restaurant} from "@prisma/client";

export const DELIVERY_SPEED_KMH=20;
const radians=(d:number)=>d*Math.PI/180;
export function distanceKm(a:{latitude:number;longitude:number},b:{lat:number;lng:number}) {
  const dLat=radians(b.lat-a.latitude),dLon=radians(b.lng-a.longitude);
  const h=Math.sin(dLat/2)**2+Math.cos(radians(a.latitude))*Math.cos(radians(b.lat))*Math.sin(dLon/2)**2;
  return 6371*2*Math.asin(Math.sqrt(Math.min(1,Math.max(0,h))));
}
export function deliveryEstimate(profile:Pick<Profile,"latitude"|"longitude">,restaurant:Pick<Restaurant,"lat"|"lng">,prepMinutes:number){
  const distance=distanceKm(profile,restaurant);
  const travel=Math.ceil(distance/DELIVERY_SPEED_KMH*60);
  return {distance_km:Math.round(distance*100)/100,travel_minutes:travel,eta_minutes:prepMinutes+travel};
}
