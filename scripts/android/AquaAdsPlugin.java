package com.mafiaaqua.game;

import android.app.Activity;
import android.content.pm.ApplicationInfo;
import android.os.Handler;
import android.os.Looper;
import android.os.SystemClock;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.google.android.gms.ads.AdError;
import com.google.android.gms.ads.AdRequest;
import com.google.android.gms.ads.FullScreenContentCallback;
import com.google.android.gms.ads.LoadAdError;
import com.google.android.gms.ads.MobileAds;
import com.google.android.gms.ads.interstitial.InterstitialAd;
import com.google.android.gms.ads.interstitial.InterstitialAdLoadCallback;
import com.google.android.gms.ads.rewarded.RewardedAd;
import com.google.android.gms.ads.rewarded.RewardedAdLoadCallback;
import com.google.android.gms.ads.rewarded.ServerSideVerificationOptions;
import com.google.android.ump.ConsentInformation;
import com.google.android.ump.ConsentRequestParameters;
import com.google.android.ump.UserMessagingPlatform;
import java.util.UUID;

@CapacitorPlugin(name = "AquaAds")
public class AquaAdsPlugin extends Plugin {
    private static final String REWARDED = "__AQUA_REWARDED__";
    private static final String INTERSTITIAL = "__AQUA_INTERSTITIAL__";
    private static final String TEST_REWARDED = "ca-app-pub-3940256099942544/5224354917";
    private static final String TEST_INTERSTITIAL = "ca-app-pub-3940256099942544/1033173712";
    private final Handler main = new Handler(Looper.getMainLooper());
    private ConsentInformation consent;
    private boolean consentUpdated, initialized, busy, showing;
    private long serial, loadedAt;
    private String preparedId;
    private boolean preparedTest;
    private RewardedAd rewarded;
    private InterstitialAd interstitial;
    private PluginCall pendingPrepare;
    private PluginCall pendingShow;

    private boolean isDebug() {
        return (getContext().getApplicationInfo().flags & ApplicationInfo.FLAG_DEBUGGABLE) != 0;
    }
    private boolean usable() {
        Activity a=getActivity();
        return a != null && !a.isFinishing() && !a.isDestroyed();
    }
    private void reply(PluginCall call, boolean ok, String reason) {
        JSObject r=new JSObject();
        r.put("ok",ok); r.put("reason",reason); call.resolve(r);
    }
    @PluginMethod public void status(PluginCall call) {
        JSObject r=new JSObject();r.put("debug",isDebug());
        call.resolve(r);
    }
    private void resetReady() {
        preparedId=null; rewarded=null; interstitial=null;loadedAt=0;
    }
    private void finishPrepare(long n, boolean ok, String reason) {
        if (n!=serial || pendingPrepare==null) return;
        PluginCall call=pendingPrepare;pendingPrepare=null;busy=false;
        if (!ok) {resetReady();reply(call,false,reason);return;}
        preparedId=UUID.randomUUID().toString();loadedAt=SystemClock.elapsedRealtime();
        JSObject r=new JSObject();r.put("ok",true);r.put("id",preparedId);r.put("test",preparedTest);call.resolve(r);
    }
    private void withConsent(long n, boolean interactive, Runnable ready) {
        if (!usable()) {finishPrepare(n,false,"unavailable");return;}
        if(consent==null) consent=UserMessagingPlatform.getConsentInformation(getContext());
        Runnable decide=()->{
            if(n!=serial||pendingPrepare==null)return;
            if(interactive) {
                UserMessagingPlatform.loadAndShowConsentFormIfRequired(getActivity(),error->{
                    if(n!=serial||pendingPrepare==null)return;
                    if(consent.canRequestAds())ready.run();
                    else finishPrepare(n,false,"consent");
                });
            } else if(consent.canRequestAds()) ready.run();
            else finishPrepare(n,false,"consent");
        };
        if(consentUpdated){decide.run();return;}
        consent.requestConsentInfoUpdate(getActivity(),new ConsentRequestParameters.Builder().build(),
            ()->{consentUpdated=true;decide.run();},
            error->{consentUpdated=true;decide.run();});
    }
    private void loadAd(long n, String kind, boolean test) {
        if(n!=serial||pendingPrepare==null||!usable())return;
        Runnable load=()->{
            if(n!=serial||pendingPrepare==null||!usable())return;
            AdRequest request=new AdRequest.Builder().build();
            if("rewarded".equals(kind)) {
                RewardedAd.load(getActivity(),test?TEST_REWARDED:REWARDED,request,new RewardedAdLoadCallback(){
                    @Override public void onAdLoaded(RewardedAd ad){if(n!=serial||pendingPrepare==null)return;rewarded=ad;finishPrepare(n,true,"ready");}
                    @Override public void onAdFailedToLoad(LoadAdError error){finishPrepare(n,false,"unavailable");}
                });
            } else {
                InterstitialAd.load(getActivity(),test?TEST_INTERSTITIAL:INTERSTITIAL,request,new InterstitialAdLoadCallback(){
                    @Override public void onAdLoaded(InterstitialAd ad){if(n!=serial||pendingPrepare==null)return;interstitial=ad;finishPrepare(n,true,"ready");}
                    @Override public void onAdFailedToLoad(LoadAdError error){finishPrepare(n,false,"unavailable");}
                });
            }
        };
        if(initialized){load.run();return;}
        MobileAds.initialize(getContext(), result->main.post(()->{initialized=true;load.run();}));
    }
    @PluginMethod public void prepare(PluginCall call) {
        main.post(()->{
            String kind=call.getString("kind","");
            boolean debug=isDebug(), live=Boolean.TRUE.equals(call.getBoolean("live",false));
            if(!("rewarded".equals(kind)||"interstitial".equals(kind))||(!debug&&!live)||busy||showing||!usable()) {
                reply(call,false,"unavailable");return;
            }
            resetReady();pendingPrepare=call;busy=true;preparedTest=debug;
            long n=++serial;
            main.postDelayed(()->finishPrepare(n,false,"timeout"),30000);
            withConsent(n,"rewarded".equals(kind),()->loadAd(n,kind,debug));
        });
    }
    @PluginMethod public void discard(PluginCall call) {
        main.post(()->{
            if(pendingPrepare!=null)finishPrepare(serial,false,"cancelled");
            ++serial;resetReady();reply(call,true,"discarded");
        });
    }
    @PluginMethod public void show(PluginCall call) {
        main.post(()->{
            String id=call.getString("id",""), token=call.getString("token","");
            if(showing||busy||!usable()||!getActivity().hasWindowFocus()||preparedId==null||
               !preparedId.equals(id)||SystemClock.elapsedRealtime()-loadedAt>600000||
               consent==null||!consent.canRequestAds()) {reply(call,false,"unavailable");return;}
            RewardedAd reward=rewarded;InterstitialAd full=interstitial;boolean test=preparedTest;
            if(reward!=null&&!test&&!token.matches("[a-f0-9]{64}")) {resetReady();reply(call,false,"invalid");return;}
            resetReady();showing=true;pendingShow=call;
            final boolean[] earned={false},shown={false};
            FullScreenContentCallback events=new FullScreenContentCallback(){
                @Override public void onAdShowedFullScreenContent(){shown[0]=true;}
                @Override public void onAdDismissedFullScreenContent(){finishShow(shown[0],earned[0],test);}
                @Override public void onAdFailedToShowFullScreenContent(AdError e){finishShow(false,false,test);}
            };
            try{
                if(reward!=null){
                    if(!test)reward.setServerSideVerificationOptions(new ServerSideVerificationOptions.Builder().setCustomData(token).build());
                    reward.setFullScreenContentCallback(events);
                    reward.show(getActivity(),item->earned[0]=true);
                }else if(full!=null){full.setFullScreenContentCallback(events);full.show(getActivity());}
                else finishShow(false,false,test);
            }catch(RuntimeException e){finishShow(false,false,test);}
        });
    }
    private void finishShow(boolean shown,boolean earned,boolean test){
        PluginCall c=pendingShow;pendingShow=null;showing=false;
        if(c==null)return;
        JSObject r=new JSObject();r.put("ok",shown);r.put("earned",earned);r.put("test",test);c.resolve(r);
    }
    @PluginMethod public void privacy(PluginCall call){
        main.post(()->{
            if(!usable()||busy||showing){reply(call,false,"unavailable");return;}
            if(consent==null)consent=UserMessagingPlatform.getConsentInformation(getContext());
            resetReady();busy=true;
            Runnable show=()->{
                if(!usable()){busy=false;reply(call,false,"unavailable");return;}
                if(consent.getPrivacyOptionsRequirementStatus()!=ConsentInformation.PrivacyOptionsRequirementStatus.REQUIRED){
                    busy=false;reply(call,true,"notRequired");return;
                }
                UserMessagingPlatform.showPrivacyOptionsForm(getActivity(),error->{busy=false;reply(call,error==null,error==null?"done":"unavailable");});
            };
            if(consentUpdated)show.run();
            else consent.requestConsentInfoUpdate(getActivity(),new ConsentRequestParameters.Builder().build(),
              ()->{consentUpdated=true;show.run();},error->{consentUpdated=true;show.run();});
        });
    }
    @Override protected void handleOnDestroy(){
        main.post(()->{
            if(pendingPrepare!=null)finishPrepare(serial,false,"unavailable");
            ++serial;resetReady();if(pendingShow!=null)finishShow(false,false,preparedTest);
        });
    }
}
