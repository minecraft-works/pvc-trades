# @no-error: a map opened from the cart needs the code that drew the cart's stops (the one maps chunk), so it can't fail to load there; the Map view's own failure is results-map's "A Map view whose code fails to load is told…"
@no-error
Feature: Map View Close and History Behavior
  As a user viewing a shop on the in-page Map view (from a route stop, trade row, or dialog)
  I want Escape and clicks on the map to keep the Map view open, and Back/Forward to move cleanly between the map and the dialog that opened it

  Background:
    Given the app is loaded with mock shop data
    And I add a nether shop at (100, 50) to my cart

  @shop-map @dialog @click
  Scenario: Clicking on the map does not close the Map view
    When I show the route stop "Blaze" on the map
    And I click on the map area
    Then the Map view should stay open

  @shop-map @dialog @drag
  Scenario: Dragging from map to outside does not close the Map view
    When I show the route stop "Blaze" on the map
    And I mousedown on the map area
    And I drag to outside the map
    And I release the mouse outside the map
    Then the Map view should stay open

  # A tap on the ground puts the stop's shop away: a step Back undoes
  @shop-map @dialog @touch
  Scenario: On a phone a tap on the map and a swipe that ends off it leave the Map view open, and Back still returns to the cart
    Given the screen is a phone's, 390 pixels wide
    When I tap the route stop "Blaze" to show it on the map
    And I tap the map where no shop is
    Then the Map view still shows, its tab chosen
    When I swipe from the map up past its top
    Then the Map view still shows, its tab chosen
    When I go back in the browser
    Then the map should show the shop "Nether Coords Shop" by "NetherCoordsOwner"
    When I go back in the browser
    Then the Map view should be closed
    And the cart dialog should be open

  @shop-map @dialog
  Scenario: Back closes a map opened from the cart and opens the cart again; Forward shows the map again
    When I show the route stop "Blaze" on the map
    And I go back in the browser
    Then the Map view should be closed
    And the cart dialog should be open
    When I go forward in the browser
    Then the Map view should stay open
    And the cart dialog should be closed
    When I go back in the browser
    Then the Map view should be closed
    And the cart dialog should be open

  @shop-map @dialog @keyboard
  Scenario: With a dialog open, Back goes through the page beneath it
    When I choose the "Map" tab
    And I open the cart dialog
    And I go back in the browser
    Then the trades show in the table
    And the cart dialog should be open
    When I go forward in the browser
    Then the Map view shows the results map in the page, under the search
    And the cart dialog should be open