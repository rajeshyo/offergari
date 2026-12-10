package in.offergadi.app;

import android.content.Intent;
import android.content.pm.PackageManager;
import android.content.pm.ResolveInfo;
import android.net.Uri;
import android.os.Bundle;
import androidx.activity.result.ActivityResult;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.util.List;

/**
 * Opens a UPI app (GPay / PhonePe / Paytm / any) for a upi://pay link and waits for it
 * with startActivityForResult, so the UPI app closes back into OfferGari when the user
 * pays or presses back, and the UPI response (Status, txnId, ApprovalRefNo) is returned.
 */
@CapacitorPlugin(name = "UpiPay")
public class UpiPayPlugin extends Plugin {

    @PluginMethod
    public void apps(PluginCall call) {
        PackageManager pm = getContext().getPackageManager();
        Intent probe = new Intent(Intent.ACTION_VIEW, Uri.parse("upi://pay?pa=test@upi&pn=Test&am=1.00&cu=INR"));
        List<ResolveInfo> list = pm.queryIntentActivities(probe, 0);
        JSArray arr = new JSArray();
        for (ResolveInfo ri : list) {
            if (ri.activityInfo == null) continue;
            JSObject o = new JSObject();
            o.put("packageName", ri.activityInfo.packageName);
            o.put("name", String.valueOf(ri.loadLabel(pm)));
            arr.put(o);
        }
        JSObject ret = new JSObject();
        ret.put("apps", arr);
        call.resolve(ret);
    }

    @PluginMethod
    public void pay(PluginCall call) {
        String url = call.getString("url");
        String pkg = call.getString("packageName");
        if (url == null || !url.startsWith("upi://")) {
            call.reject("Invalid UPI link", "BAD_LINK");
            return;
        }
        PackageManager pm = getContext().getPackageManager();
        Intent intent = new Intent(Intent.ACTION_VIEW, Uri.parse(url));
        if (pkg != null && !pkg.isEmpty()) {
            intent.setPackage(pkg);
            if (pm.queryIntentActivities(intent, 0).isEmpty()) {
                call.reject("This UPI app is not installed", "NOT_INSTALLED");
                return;
            }
        } else {
            if (pm.queryIntentActivities(intent, 0).isEmpty()) {
                call.reject("No UPI app found on this phone", "NO_UPI_APP");
                return;
            }
            intent = Intent.createChooser(intent, "Pay with UPI");
        }
        try {
            startActivityForResult(call, intent, "payResult");
        } catch (Exception e) {
            call.reject("Could not open the UPI app", "OPEN_FAILED", e);
        }
    }

    @ActivityCallback
    private void payResult(PluginCall call, ActivityResult result) {
        if (call == null) return;
        JSObject ret = new JSObject();
        String response = "";
        Intent data = result.getData();
        if (data != null) {
            String r = data.getStringExtra("response");
            if (r == null) {
                Bundle extras = data.getExtras();
                if (extras != null) {
                    Object v = extras.get("response");
                    if (v == null) v = extras.get("Status");
                    if (v != null) r = String.valueOf(v);
                }
            }
            if (r != null) response = r;
        }
        String status = "";
        String txnId = "";
        String approvalRef = "";
        String txnRef = "";
        for (String part : response.split("&")) {
            int i = part.indexOf('=');
            if (i <= 0) continue;
            String k = part.substring(0, i).trim().toLowerCase();
            String v = Uri.decode(part.substring(i + 1).trim());
            if (k.equals("status")) status = v.toUpperCase();
            else if (k.equals("txnid")) txnId = v;
            else if (k.equals("approvalrefno")) approvalRef = v;
            else if (k.equals("txnref")) txnRef = v;
        }
        if (status.isEmpty()) status = response.isEmpty() ? "CANCELLED" : "UNKNOWN";
        if (status.startsWith("SUCCESS")) status = "SUCCESS";
        ret.put("resultCode", result.getResultCode());
        ret.put("response", response);
        ret.put("status", status);
        ret.put("txnId", txnId);
        ret.put("approvalRef", approvalRef);
        ret.put("txnRef", txnRef);
        call.resolve(ret);
    }
}
