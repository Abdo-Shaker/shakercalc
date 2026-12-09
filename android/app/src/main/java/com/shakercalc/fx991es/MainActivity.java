package com.shakercalc.fx991es;

import android.content.pm.ActivityInfo;
import android.os.Bundle;
import android.webkit.JavascriptInterface;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        if (this.bridge != null && this.bridge.getWebView() != null) {
            this.bridge.getWebView().addJavascriptInterface(new OrientationBridge(), "AndroidOrientation");
        }
    }

    public class OrientationBridge {
        @JavascriptInterface
        public void setLandscapeAllowed(final boolean allow) {
            runOnUiThread(() -> setRequestedOrientation(
                allow ? ActivityInfo.SCREEN_ORIENTATION_SENSOR : ActivityInfo.SCREEN_ORIENTATION_PORTRAIT
            ));
        }
    }
}
