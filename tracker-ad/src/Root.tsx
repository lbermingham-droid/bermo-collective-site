import { Composition, Still } from "remotion";
import { Advent, ADVENT_FPS, adventDuration } from "./Advent";
import { Advent3D } from "./Advent3D";
import { AdventAI, AAI_FPS, adventAIDuration } from "./AdventAI";
import { ShopSmall, SHOP_FPS, SHOP_DURATION } from "./Shop";
import { Ad, FPS, DURATION } from "./Ad";
import { SiteClip, SITE_FPS, SITE_DURATION } from "./SiteClip";
import { CoverApp, CoverGym, CoverClass, CoverGymB, PhoneFlat, CoverPost, CoverHandA, CoverHandB, CoverHandC } from "./Covers";
import { InstaPhoto, InstaColorways, AppColorways, AppDark, AppBlocks, AppAgreed, AppBlueYellow, AppFlipped, AppBrand, AppBright, BrandBoards, InstaReel, INSTA_FPS, REEL_DURATION } from "./Insta";
import { AdventDay, AD_FPS, adventDayDuration } from "./AdventDay";
export const Root = () => <>
  <Composition id="Ad" component={Ad} durationInFrames={DURATION} fps={FPS} width={1080} height={1920} />
  <Composition id="SiteClip" component={SiteClip} durationInFrames={SITE_DURATION} fps={SITE_FPS} width={1080} height={2208} />
  <Composition id="InstaReel" component={InstaReel} durationInFrames={REEL_DURATION} fps={INSTA_FPS} width={1080} height={1920} />
  <Still id="CoverApp" component={CoverApp} width={1080} height={1920} />
  <Still id="CoverGym" component={CoverGym} width={1080} height={1920} />
  <Still id="CoverGymB" component={CoverGymB} width={1080} height={1920} />
  <Still id="PhoneFlat" component={PhoneFlat} width={1180} height={2330} />
  <Still id="CoverPost" component={CoverPost} width={1080} height={1350} />
  <Still id="CoverHandA" component={CoverHandA} width={1080} height={1920} />
  <Still id="CoverHandC" component={CoverHandC} width={1080} height={1920} />
  <Still id="CoverHandB" component={CoverHandB} width={1080} height={1920} />
  <Still id="CoverClass" component={CoverClass} width={1080} height={1920} />
  <Still id="InstaPhoto" component={InstaPhoto} width={1080} height={1350} />
  <Still id="InstaColorways" component={InstaColorways} width={2160} height={2700} />
  <Still id="AppColorways" component={AppColorways} width={2200} height={2130} />
  <Still id="AppDark" component={AppDark} width={1780} height={2280} />
  <Still id="AppBlocks" component={AppBlocks} width={2230} height={3110} />
  <Still id="AppAgreed" component={AppAgreed} width={2200} height={2130} />
  <Still id="AppBlueYellow" component={AppBlueYellow} width={1680} height={2180} />
  <Still id="AppFlipped" component={AppFlipped} width={2200} height={2130} />
  <Still id="AppBrand" component={AppBrand} width={2230} height={3110} />
  <Still id="AppBright" component={AppBright} width={2230} height={3110} />
  <Still id="BrandBoards" component={BrandBoards} width={2160} height={2700} />
  <Composition id="ShopSmall" component={ShopSmall} durationInFrames={SHOP_DURATION} fps={SHOP_FPS} width={1080} height={1920} />
  <Composition id="Advent" component={Advent} durationInFrames={adventDuration(1)} fps={ADVENT_FPS} width={1080} height={1920} defaultProps={{ day: 1 }} calculateMetadata={({ props }) => ({ durationInFrames: adventDuration(props.day) })} />
  <Composition id="Advent3D" component={Advent3D} durationInFrames={190} fps={30} width={1080} height={1920} defaultProps={{ day: 6 }} />
  <Composition id="AdventDay" component={AdventDay} durationInFrames={adventDayDuration(1)} fps={AD_FPS} width={1080} height={1920} defaultProps={{ day: 1, hold: 5 }} calculateMetadata={({ props }) => ({ durationInFrames: adventDayDuration(props.day, props.hold) })} />
  <Composition id="AdventAI" component={AdventAI} durationInFrames={adventAIDuration(1)} fps={AAI_FPS} width={1080} height={1920} defaultProps={{ day: 1 }} calculateMetadata={({ props }) => ({ durationInFrames: adventAIDuration(props.day) })} />
</>;
